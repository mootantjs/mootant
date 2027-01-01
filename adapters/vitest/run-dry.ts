import type { TestSpecification } from 'vitest/node'

import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { VitestHandle } from './types/vitest-session-state'
import type { VitestHeartbeat } from './types/vitest-worker'
import type { DryFile } from '../../types/adapter/dry-file'
import type { DryTest } from '../../types/adapter/dry-test'

import { compareDryEntries } from '../../core/run/compare-dry-entries'
import { readEnvironmentHashes } from './read-environment-hashes'
import { compareCodeUnits } from '../../core/compare-code-units'
import { collectDependencies } from './collect-dependencies'
import { indexSwitchedFiles } from './index-switched-files'
import { resetRunDirectory } from './reset-run-directory'
import { runSpecifications } from './run-specifications'
import { getFileHash } from './worker/get-file-hash'
import { watchHeartbeats } from './watch-heartbeats'
import { stopHungWorker } from './stop-hung-worker'
import { watchUnitEnds } from './watch-unit-ends'
import { readOutFiles } from './read-out-files'
import { getVitePath } from './get-vite-path'
import { getFileKey } from './get-file-key'

/**
 * Runs the selected test files without a mutant, each test twice in a row or,
 * without `repeat`, once, recording the mutant sites every try and every test
 * file evaluated. The switched files are read again from the context first;
 * files the core removed are invalidated, so their switched text is not served
 * from Vite's cache. Without instrumentation, every switched file is
 * invalidated before and after the run, so it is transformed again. A watchdog
 * stops a worker whose try runs past the request's test budget plus the test's
 * own timeout and the timeouts of its hooks, or whose work outside tries runs
 * past the file budget plus the timeouts of the file's suite hooks, and reports
 * it in `hung`. A test file that ran only for its computed imports and loaded
 * no related file is left out of the result, unless it failed outside its tests
 * (`dropUnrelated`). A test file that passed tells what it depended on only
 * when all of it is known (`hidePartial`). Each test file that ends is reported
 * to the context's `onUnitEnd`. Mutant sites the main process evaluated since
 * the session started, such as in a `globalSetup` file, are reported in
 * `outside`. The hashes of the environment variables of each project's workers
 * are kept in the session state for `getCacheInputs`.
 *
 * @param handle - Live Vitest instance of the session.
 * @param request - Related files, test files, repeats and whether to serve
 *   switched texts.
 * @returns Tests with their tries, test files, and the switched files served
 *   and found changed.
 */
export async function runDry(
  handle: VitestHandle,
  request: DryRunRequest,
): Promise<DryRunResult> {
  let { context, vitest, state } = handle
  let next = indexSwitchedFiles(context.files, state)
  if (state.files !== null) {
    for (let [key, entry] of state.files) {
      if (!next.has(key)) {
        vitest.invalidateFile(getVitePath(entry.file))
      }
    }
  }
  state.files = next
  state.served.clear()
  state.mismatched.clear()
  if (!request.instrumented) {
    state.instrumented = false
    invalidateSwitched(handle)
  }
  try {
    let { specifications, extra } = await findSpecifications(handle, request)
    resetRunDirectory(context.workDirectory)
    let hung: VitestHeartbeat[] = []
    let watch = watchHeartbeats(context.workDirectory, async beat => {
      if (await stopHungWorker(beat.pid, state.pool)) {
        hung.push(beat)
      }
    })
    let { onUnitEnd } = context
    let ends = watchUnitEnds(
      context.workDirectory,
      state.pool,
      onUnitEnd === undefined ? undefined : (
        () => {
          onUnitEnd()
        }
      ),
    )
    let error: string | null
    try {
      error = await runSpecifications(
        handle,
        { timeouts: request.timeouts, repeat: request.repeat, mode: 'dry' },
        specifications,
      )
    } finally {
      ends.stop()
      await watch.stop()
    }
    Object.assign(
      state.environment,
      readEnvironmentHashes(context.workDirectory),
    )
    let read = await readDryResult(handle, specifications, error)
    let result = dropUnrelated(read.result, {
      related: request.related,
      keys: handle.state.keys,
      extra,
    })
    hidePartial(result, read.partial)
    return {
      ...result,
      hung: hung.map(beat => ({
        name: beat.name,
        test: beat.test,
        file: beat.file,
      })),
    }
  } finally {
    if (!request.instrumented) {
      state.instrumented = true
      invalidateSwitched(handle)
    }
  }
}

/**
 * Builds the result of a dry run from the out files. A test file without an end
 * record failed to load, with the run's error as its message. The time a file
 * spent outside tries after loading, such as in suite hooks, is its whole time
 * minus loading and its tries. What a test file depended on comes from its end
 * record (`collectDependencies`); it may depend on more when one of its modules
 * takes only the names of the files `import.meta.glob` finds, as Vite does not
 * link these files to it. Whether its units run every test, and its modules
 * that Vite links such files to, are kept for later runs
 * (`VitestSessionState`).
 *
 * @param handle - Live Vitest instance of the session.
 * @param specifications - Test files that ran.
 * @param error - First unhandled error of the run, or null.
 * @returns Result of the dry run, and those of its test files that may depend
 *   on more than they tell.
 */
async function readDryResult(
  handle: VitestHandle,
  specifications: readonly TestSpecification[],
  error: string | null,
): Promise<{ result: Omit<DryRunResult, 'hung'>; partial: Set<DryFile> }> {
  let { context, vitest, state } = handle
  let mismatched = [...state.mismatched].toSorted(compareCodeUnits)
  let outside = [...state.outside].toSorted(compareCodeUnits)
  let served = [...state.served].toSorted(compareCodeUnits)
  let tsconfigs = new Map<string, string[]>()
  let entries = new Map(
    specifications.map(({ moduleId, project }) => [
      getFileHash(moduleId, project.name),
      { project: project.name, source: project, file: moduleId },
    ]),
  )
  let reported = new Set<string>()
  let collecting: [DryFile, Parameters<typeof collectDependencies>[0]][] = []
  let partial = new Set<DryFile>()
  let files: DryFile[] = []
  let tests: DryTest[] = []
  let outputs = readOutFiles(vitest, context.workDirectory, new Map())
  for (let [name, records] of outputs) {
    let hash = name.split('-', 1)[0]!
    let { project, source, file } = entries.get(hash)!
    let ended = false
    let tried = 0
    reported.add(hash)
    for (let record of records) {
      if (record.kind === 'test') {
        for (let facts of record.tries) {
          tried += facts.duration
        }
        tests.push({
          id: record.tries[0]!.test,
          tries: record.tries,
          line: record.line,
          name: record.name,
          project,
          file,
        })
      } else if (record.kind === 'end') {
        ended = true
        let entry: DryFile = {
          errors: [
            ...(record.loadError === null ? [] : [record.loadError]),
            ...(record.hookError === null ? [] : [record.hookError]),
            ...record.strays,
          ],
          hookDuration: Math.max(
            0,
            record.duration - record.loadDuration - tried,
          ),
          loadFailed: record.loadError !== null || record.hookError !== null,
          loadDuration: record.loadDuration,
          environment: record.environment,
          concurrent: record.concurrent,
          modified: record.modified,
          covers: record.covers,
          hits: record.hits,
          project,
          file,
        }
        files.push(entry)
        if (record.writes) {
          state.whole.add(hash)
        } else {
          state.whole.delete(hash)
        }
        collecting.push([
          entry,
          {
            reported: record.dependencies,
            globs: state.globs,
            project: source,
            tsconfigs,
            file,
          },
        ])
      }
    }
    if (!ended) {
      files.push(createFailedFile({ project, file }, error))
    }
  }
  await Promise.all(
    collecting.map(async ([entry, input]) => {
      let collected = await collectDependencies(input)
      entry.dependencies = collected?.files ?? null
      let globs = collected?.globs ?? []
      let linked = globs.filter(id => state.globs.get(id) === false)
      let hash = getFileHash(entry.file, entry.project)
      state.dependencies.set(hash, entry.dependencies)
      state.linked.set(hash, new Set(linked))
      if (linked.length < globs.length) {
        partial.add(entry)
      }
    }),
  )
  for (let [hash, entry] of entries) {
    if (!reported.has(hash)) {
      files.push(createFailedFile(entry, error))
    }
  }
  return {
    result: {
      tests: tests.toSorted(compareDryEntries),
      files: files.toSorted(compareDryEntries),
      mismatched,
      outside,
      served,
    },
    partial,
  }
}

/**
 * Leaves out of a dry run the test files that ran only for their computed
 * imports and loaded no related file, with their tests, so that such a file
 * cannot fail the run through its tests. Paths compare by their keys
 * (`getFileKey`), as Vite resolves symbolic links and writes paths with forward
 * slashes on Windows. A file that failed outside its tests stays, as it may
 * have stopped before it loaded one, and so does a file whose worker did not
 * tell what it depended on.
 *
 * @param result - Dry run as its out files tell it.
 * @param input - Test files that ran only for their computed imports and the
 *   related files.
 * @param input.extra - Keys (`getFileHash`) of the test files that ran only for
 *   their computed imports.
 * @param input.related - Absolute paths of the related files.
 * @param input.keys - Keys of paths already computed; updated in place.
 * @returns The dry run without those test files and their tests.
 */
function dropUnrelated(
  result: Omit<DryRunResult, 'hung'>,
  input: {
    extra: ReadonlySet<string>
    related: readonly string[]
    keys: Map<string, string>
  },
): Omit<DryRunResult, 'hung'> {
  let { related, extra, keys } = input
  if (extra.size === 0) {
    return result
  }
  let paths = new Set(related.map(file => getFileKey(file, keys)))
  let dropped = new Set(
    result.files
      .filter(
        ({ dependencies, loadFailed, project, file }) =>
          extra.has(getFileHash(file, project)) &&
          !loadFailed &&
          dependencies?.some(dependency =>
            paths.has(getFileKey(dependency, keys)),
          ) === false,
      )
      .map(({ project, file }) => getFileHash(file, project)),
  )
  /**
   * Tells whether a test file, or the test file of a test, stays.
   *
   * @param entry - Test file or test, with its project.
   * @returns False for a test file left out and its tests.
   */
  function isKept(entry: { project: string; file: string }): boolean {
    return !dropped.has(getFileHash(entry.file, entry.project))
  }
  return {
    ...result,
    files: result.files.filter(isKept),
    tests: result.tests.filter(isKept),
  }
}

/**
 * Finds the test files of a dry run, in every project that includes them: those
 * that import a related file, and those that call `import()` with a computed
 * specifier (`VitestSessionState.computedImports`), as Vitest cannot tell what
 * they load; with selected files, only those, so that a test file that ran for
 * its computed imports runs again when the core names it. The related files go
 * to Vitest in the form of its module graphs (`getVitePath`), as Vitest gives
 * them when it resolves them itself.
 *
 * @param handle - Live Vitest instance of the session.
 * @param request - Related files and selected test files of the dry run.
 * @returns Specifications to run, and the keys (`getFileHash`) of those that
 *   run only for their computed imports, none with selected files.
 */
async function findSpecifications(
  handle: VitestHandle,
  request: DryRunRequest,
): Promise<{ specifications: TestSpecification[]; extra: Set<string> }> {
  let { vitest, state } = handle
  let related: TestSpecification[]
  vitest.config.related = request.related.map(file => getVitePath(file))
  try {
    related = await vitest.getRelevantTestSpecifications()
  } finally {
    vitest.config.related = undefined
  }
  related = related.filter(({ pool }) => pool !== 'typescript')
  let keys = new Set(related.map(getSpecificationHash))
  let added = state.computedImports.filter(
    specification => !keys.has(getSpecificationHash(specification)),
  )
  let specifications = [...related, ...added]
  if (request.files === null) {
    return { extra: new Set(added.map(getSpecificationHash)), specifications }
  }
  let selected = new Set(
    request.files.map(({ project, file }) => getFileHash(file, project)),
  )
  return {
    specifications: specifications.filter(specification =>
      selected.has(getSpecificationHash(specification)),
    ),
    extra: new Set(),
  }
}

/**
 * Takes the list of what it depended on from each test file that may depend on
 * more, so the cache keeps nothing of it. One that failed keeps the list, by
 * which the core finds the switched file that broke it.
 *
 * @param result - Dry run without the test files left out.
 * @param partial - Test files whose lists are not complete; changed in place.
 */
function hidePartial(
  result: Omit<DryRunResult, 'hung'>,
  partial: ReadonlySet<DryFile>,
): void {
  let failed = new Set(
    result.tests
      .filter(({ tries }) => tries[0]!.failed)
      .map(({ project, file }) => getFileHash(file, project)),
  )
  for (let entry of partial) {
    let { loadFailed, project, file } = entry
    if (!loadFailed && !failed.has(getFileHash(file, project))) {
      entry.dependencies = null
    }
  }
}

/**
 * Builds the entry of a test file that did not report its end.
 *
 * @param entry - Test file and its project.
 * @param entry.project - Name of the project, or an empty string.
 * @param entry.file - Absolute path of the test file.
 * @param error - First unhandled error of the run, or null.
 * @returns Test file that failed to load.
 */
function createFailedFile(
  entry: { project: string; file: string },
  error: string | null,
): DryFile {
  return {
    errors: [error ?? 'The test runner did not report this file.'],
    project: entry.project,
    concurrent: false,
    file: entry.file,
    loadFailed: true,
    hookDuration: 0,
    loadDuration: 0,
    covers: [],
    hits: 0,
  }
}

/**
 * Drops every switched file from Vitest's module graphs, so the next run
 * transforms it again; the graphs know it by its form there (`getVitePath`).
 *
 * @param handle - Live Vitest instance of the session.
 */
function invalidateSwitched(handle: VitestHandle): void {
  for (let entry of handle.context.files) {
    handle.vitest.invalidateFile(getVitePath(entry.file))
  }
}

/**
 * Builds the key of a test file in its project, the one its out files start
 * with.
 *
 * @param specification - Test file and its project.
 * @returns Hash of the path and the name of the project (`getFileHash`).
 */
function getSpecificationHash(specification: TestSpecification): string {
  return getFileHash(specification.moduleId, specification.project.name)
}
