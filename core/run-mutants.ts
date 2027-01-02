import { availableParallelism } from 'node:os'

import type { BuiltInAdapters } from '../types/adapter/built-in-adapters'
import type { AdapterSession } from '../types/adapter/adapter-session'
import type { SwitchedFile } from '../types/adapter/switched-file'
import type { SinceRevision } from '../types/git/since-revision'
import type { TestAdapter } from '../types/adapter/test-adapter'
import type { FileMutants } from '../types/mutant/file-mutants'
import type { RunSettings } from '../types/config/run-settings'
import type { ProjectTree } from '../types/cache/project-tree'
import type { DrySnapshot } from '../types/cache/dry-snapshot'
import type { Diagnostic } from '../types/mutant/diagnostic'
import type { DryAnalysis } from '../types/run/dry-analysis'
import type { ReportFile } from '../types/run/report-file'
import type { RunResult } from '../types/run/run-result'
import type { DryFile } from '../types/adapter/dry-file'
import type { RunState } from '../types/run/run-state'
import type { RunEvent } from '../types/run/run-event'

import { createSwitchedFiles } from './instrument/create-switched-files'
import { getComponentFramework } from './parser/get-component-framework'
import { createSnapshotSession } from './cache/create-snapshot-session'
import { checkSurvivorTypes } from './typecheck/check-survivor-types'
import { selectChangedMutants } from './files/select-changed-mutants'
import { hashAdapterSettings } from './cache/hash-adapter-settings'
import { createDryReuseMiss } from './cache/create-dry-reuse-miss'
import { getDrySnapshotPath } from './cache/get-dry-snapshot-path'
import { loadSvelteCompiler } from './parser/load-svelte-compiler'
import { resolveRunSettings } from './config/resolve-run-settings'
import { getPackageDirectory } from './run/get-package-directory'
import { createWorkDirectory } from './run/create-work-directory'
import { previewIsolatedUnit } from './run/preview-isolated-unit'
import { recordFinishedUnits } from './run/record-finished-units'
import { getDrySnapshotKey } from './cache/get-dry-snapshot-key'
import { resolveMutantIds } from './identity/resolve-mutant-ids'
import { createDrySnapshot } from './cache/create-dry-snapshot'
import { markOutsideMutants } from './run/mark-outside-mutants'
import { assertBatchSession } from './run/assert-batch-session'
import { checkDrySnapshot } from './cache/check-dry-snapshot'
import { applyCachedBatch } from './cache/apply-cached-batch'
import { applyCachedUnits } from './cache/apply-cached-units'
import { runIsolatedRounds } from './run/run-isolated-rounds'
import { computeStaticCost } from './run/compute-static-cost'
import { loadVueCompiler } from './parser/load-vue-compiler'
import { hashProjectTree } from './cache/hash-project-tree'
import { saveDrySnapshot } from './cache/save-dry-snapshot'
import { readDrySnapshot } from './cache/read-dry-snapshot'
import { prepareRunCache } from './cache/prepare-run-cache'
import { listFileMutants } from './files/list-file-mutants'
import { readChangedLines } from './git/read-changed-lines'
import { checkReportFiles } from './run/check-report-files'
import { isDryReuseMiss } from './cache/is-dry-reuse-miss'
import { readTestImports } from './run/read-test-imports'
import { getTestFileKey } from './run/get-test-file-key'
import { compareCodeUnits } from './compare-code-units'
import { runBatchPhases } from './run/run-batch-phases'
import { createRunState } from './run/create-run-state'
import { getDisplayPath } from './run/get-display-path'
import { selectRunFiles } from './run/select-run-files'
import { getReportFiles } from './run/get-report-files'
import { resolveAdapter } from './run/resolve-adapter'
import { REPORT_FORMATS } from './run/report-formats'
import { saveRunCache } from './cache/save-run-cache'
import { readRunCache } from './cache/read-run-cache'
import { getCachePath } from './cache/get-cache-path'
import { countVerdicts } from './run/count-verdicts'
import { decideResults } from './run/decide-results'
import { untilAborted } from './run/until-aborted'
import { guardSession } from './run/guard-session'
import { runDryPhase } from './run/run-dry-phase'
import { prepareRun } from './config/prepare-run'
import { readDryRun } from './run/read-dry-run'

/**
 * Options of a mutation run.
 */
interface RunMutantsOptions {
  /**
   * Receives the events of the run as it goes on (see `RunEvent`): counts of
   * mutants, the start and end of the dry phase, the start of every later run
   * of the test runner, finished units, what the tests write and notes.
   */
  onProgress?(event: RunEvent): void

  /**
   * Adapters that come with mootant; the command line passes them, so the core
   * never names a test runner.
   */
  builtIns: BuiltInAdapters

  /**
   * Parallel units (`--parallel-units`): isolated units of one test file may
   * run at the same time; over `run.parallelUnits`. With an adapter that cannot
   * run them so, the run notes it and runs them one after another.
   */
  parallelUnits?: boolean

  /**
   * Incremental mode (`--incremental`): a cached verdict is reused while the
   * region of its mutant (see `getMutantRegions`) and what its test file reads
   * outside the mutated files stay the same, even after changes elsewhere,
   * which may leave it stale; over `run.incremental`.
   */
  incremental?: boolean

  /**
   * Ids of the only mutants to run (`--mutant`); every mutant when omitted.
   */
  mutantIds?: string[]

  /**
   * Interrupts the run once aborted, such as on a signal to the command line:
   * no further run of the test runner starts, the adapter stops the running one
   * (`AdapterContext.signal`), what the units it stopped gave is dropped, the
   * session closes, the work directory is removed and the run rejects with the
   * signal's reason. Last, unless the cache is off, the verdicts that were
   * final before are saved, so the next run tests only the rest. A signal that
   * comes once the verdicts are saved lets the run end as without it, unless
   * the types of its survivors are still to be checked: the check stops and the
   * run rejects with the signal's reason (`checkSurvivorTypes`). Once aborted,
   * the run does not save its dry run.
   */
  signal?: AbortSignal

  /**
   * Most test files at once; over `run.concurrency`.
   */
  concurrency?: number

  /**
   * Type check of the survivors in TypeScript files after the tests (false with
   * `--no-typecheck`): one whose mutant adds a type error ends with
   * `CompileError`; over `run.typecheck`.
   */
  typecheck?: boolean

  /**
   * Lowest total score that passes; over `run.threshold`.
   */
  threshold?: number

  /**
   * Paths of the report files (`--report`), relative to `cwd`, each with an
   * extension `getReportFormat` knows; over `run.report`. An empty list asks
   * for none. The command writes them after the run: the result names them, and
   * the hash of the project tree leaves them out, so rewriting them does not
   * stop the next run from reusing the dry run. The run after one first appears
   * may still run the dry run again: a folder the write creates, or a new name
   * in a folder the tests list, changes the hash. A report that is the
   * configuration file, or one file for reports of two formats, stops the run
   * before it starts. A run with an HTML report also lists the skipped
   * candidates of its files.
   */
  reports?: string[]

  /**
   * Whether to list the skipped candidates of the files as a run with an HTML
   * report does, without writing one: the page of `mootant run --ui` shows
   * them. They never change the mutants or their verdicts.
   */
  skipped?: boolean

  /**
   * Files and directories to mutate, relative to `cwd`; `run.paths`, relative
   * to the directory of the configuration, when empty.
   */
  paths: string[]

  /**
   * Path of the configuration file given with `--config`; searched for when
   * omitted.
   */
  config?: string

  /**
   * Preset that replaces the presets of the configuration.
   */
  preset?: string

  /**
   * Whether to reuse verdicts of earlier runs and save the new ones (false with
   * `--no-cache`); over `run.cache`.
   */
  cache?: boolean

  /**
   * Whether to stop once the files are listed, before the test runner starts:
   * the result has the files with their sources and diagnostics but no mutants,
   * so no verdicts, and `listedIds` still names every mutant. Files a run
   * leaves out, such as test files, stay, since only the test runner tells
   * them; the page of `mootant run --ui` shows the result before its first
   * run.
   */
  list?: boolean

  /**
   * Git revision given with `--since`: only mutants on lines changed since its
   * merge base with `HEAD` run, and the mutants that skipped candidates on
   * those lines are left to.
   */
  since?: string

  /**
   * Fast mode (`--fast`): batch runs first, with heuristic kills; over
   * `run.fast`. With an adapter without batch mode, the run notes it and
   * decides every mutant isolated.
   */
  fast?: boolean

  /**
   * Working directory of the run.
   */
  cwd: string
}

/**
 * How a run reuses and saves its dry run (`DrySnapshot`).
 */
interface DrySnapshots {
  /**
   * Hashes everything under the project root (`hashProjectTree`), once per run;
   * null when a directory or link cannot be read.
   */
  tree(): Promise<ProjectTree | null>

  /**
   * Environment variables of the main process, each with its value as the run
   * started and once the configuration loaded, as JSON text, before the test
   * runner could set any. The configuration may set a variable, and it may hand
   * on the value of one that it then changes or removes.
   */
  environment: NodeJS.ProcessEnv

  /**
   * Saved dry run that the run replays without the test runner, or null for a
   * run with the test runner, which saves its own.
   */
  replay: DrySnapshot | null

  /**
   * Hash of the settings of the adapter as the run looks for a saved dry run
   * (`hashAdapterSettings`).
   */
  settings: string
}

/**
 * What the phases of a run share with the run as they go on.
 */
interface LivePhases {
  /**
   * Saves the evidence an interrupted run has, given what the close of its
   * session told, or null before the run has a cache and without one.
   */
  save: ((closing: readonly Diagnostic[]) => Promise<void>) | null

  /**
   * What the close of the session of an interrupted run told, or null while no
   * signal ended the phases and when the session failed to close.
   */
  closing: Diagnostic[] | null

  /**
   * State of the run once it exists, so the units that end count in the live
   * verdict counts.
   */
  state: RunState | null
}

/**
 * What the phases of a run give back.
 */
interface Executed {
  /**
   * Dry run of a run with the test runner whose verdicts were cached, to save
   * for later runs once the session closed with nothing to tell, or null.
   */
  snapshot: DrySnapshot | null

  /**
   * Result of the run.
   */
  result: RunResult
}

/**
 * Runs the mutants of the given paths against the project's tests: lists the
 * mutants, starts the test runner through its adapter, hosts the mutants of
 * every file of the paths, checking that switched Svelte and Vue components
 * compile, switches the files of the selected mutants, runs the related tests
 * without a mutant, then decides every covered mutant on the isolated path,
 * where each mutant gets a fresh module graph and its whole covering test
 * files. In fast mode, runtime mutants first take the batch path, where one
 * test run tries many mutants and kills are accepted as heuristic verdicts; its
 * survivors and doubtful tries still run isolated. An adapter without batch
 * mode runs fast mode as the default mode, with a note. Mutants the test runner
 * ran outside its workers end with `Error` unless a test killed them. Unless
 * the cache is off, valid verdicts of earlier runs are reused before anything
 * runs, in incremental mode also those whose mutant kept its region, with a
 * warning that counts the mutants whose cached evidence only their region
 * matched, and the evidence of the run is saved after it, unless it has error
 * diagnostics. With `--since`, only the mutants on lines changed since the
 * merge base of the revision and `HEAD` run, with the mutants that skipped
 * candidates on those lines are left to (see `selectChangedMutants`), and when
 * there are none the test runner does not start; nor does it when only a list
 * is asked for (`list`). With `--since` or `--mutant`, the dry run still
 * relates tests to the same files as a run of every mutant, not only to the
 * files of the mutants that run. A run that writes an HTML report also lists
 * the candidates its mutators skipped. The adapter is closed and the work
 * directory removed whatever happens; what the adapter tells of its close, such
 * as a global teardown that failed, joins the diagnostics of a run that went
 * through, after its cache was saved. Last, unless the run turns it off, the
 * survivors in TypeScript files of a project with `tsconfig.json` are checked
 * with the project's TypeScript, and those whose mutant adds a type error end
 * with `CompileError` (`checkSurvivorTypes`), never cached, in replayed runs
 * too; its time joins the total. The dry run is saved after that. Unless the
 * cache is off, in fast mode, with `--since` or `--mutant`, or with an adapter
 * that cannot tell its settings before it starts (`hashAdapterSettings`), a run
 * first tries to decide its mutants from the dry run an earlier run saved and
 * cached verdicts, without starting the test runner (`replayDrySnapshot`); a
 * run that starts it hashes everything under the project root first, and once
 * its session closed with nothing to tell, saves its own dry run, leaving out
 * its work directory, which may lie in the project, or removes the saved one
 * when it cannot be replayed (`saveDrySnapshot`), with a note that names a path
 * that changed during the run; the time it takes counts in the isolated phase.
 * With parallel units, an adapter that runs them may run the isolated units of
 * one test file at the same time, and their verdicts are cached apart from
 * those of other runs; an adapter that cannot runs them one after another, with
 * a note. Once the signal of the options aborts, nothing more starts: a signal
 * while the mutants are listed or a saved dry run is checked starts no test
 * runner, and the session asks nothing more of a started one (`guardSession`),
 * whose adapter stops what runs; the session still closes and the work
 * directory is still removed. Only then, so the cleanup never waits for it, the
 * evidence from before the signal is saved, by the checks of a run that went
 * through (`saveRunCache`): that of the runs of the test runner that ended, and
 * of the units of the interrupted run whose facts were final
 * (`recordFinishedUnits`). What the interrupt stopped is never in it, nor is a
 * kill or a timeout that waits for its confirmation (`recordIsolatedUnit`). An
 * error that the close of the session tells counts as one of the run, which
 * then saves nothing. When the session fails to close, a failed run still
 * throws its own error; any other run, an interrupted one too, throws the error
 * of the close, and an interrupted one saves nothing.
 *
 * @param options - Paths, configuration, adapters and run settings.
 * @returns Verdicts, diagnostics and timings, before they are formatted.
 * @throws Error - When the configuration, the paths, a `--mutant` id, the
 *   adapter, its session or the result of an isolated run is invalid, when a
 *   report file would replace the configuration file or another report, when
 *   the changed lines cannot be read from git, when the test runner cannot
 *   start, or when tests fail without mutants; the reason of the signal of the
 *   options once it aborted before the last run of the test runner or the type
 *   check of survivors ended.
 */
export async function runMutants(
  options: RunMutantsOptions,
): Promise<RunResult> {
  let started = performance.now()
  let startedAt = Date.now()
  let environment = { ...process.env }
  let idle = new AbortController()
  let signal = options.signal ?? idle.signal
  let setup = await prepareRun(options)
  let { root, run } = setup
  let {
    parallelUnits: requestedParallel,
    fast: requestedFast,
    ...runSettings
  } = resolveRunSettings(options, run)
  let { threshold } = runSettings
  let picked = (options.mutantIds?.length ?? 0) > 0
  let reports = getReportFiles(options.reports, run.report, {
    cwd: options.cwd,
    picked,
    root,
  })
  await checkReportFiles(reports, setup.file)
  let fromConfig = options.paths.length === 0
  let paths = fromConfig ? (run.paths ?? []) : options.paths
  if (paths.length === 0) {
    throw new Error('mootant run needs paths, such as "mootant run src".')
  }
  let changes =
    options.since === undefined ?
      null
    : await readChangedLines(root, options.since)
  let since: SinceRevision | null =
    changes === null ? null : { ref: options.since!, base: changes.base }
  let listSkipped =
    options.skipped === true ||
    reports.some(({ format }) => REPORT_FORMATS[format].needsSkipped)
  let listing = await listFileMutants({
    skipped: listSkipped || changes !== null,
    knownMutatorIds: setup.knownMutatorIds,
    cwd: fromConfig ? root : options.cwd,
    regions: runSettings.cache,
    settings: setup.settings,
    mutators: setup.mutators,
    paths,
    root,
  })
  let files = selectMutants({
    changed:
      changes === null ?
        listing.files
      : selectChangedMutants(listing.files, changes.files, listSkipped),
    ids: options.mutantIds,
    listed: listing.files,
    since,
  })
  let mutants = files.flatMap(file => file.mutants)
  let listedIds = listing.files.flatMap(file =>
    file.mutants.map(mutant => mutant.id),
  )
  /**
   * Passes an event of the run on, when someone listens.
   *
   * @param event - Event to pass on.
   */
  function report(event: RunEvent): void {
    options.onProgress?.(event)
  }
  report({
    ignored: mutants.filter(mutant => mutant.status === 'Ignored').length,
    files: files.filter(file => file.mutants.length > 0).length,
    total: mutants.length,
    kind: 'mutants',
  })
  let resolved = await resolveAdapter(run.runner, root, options.builtIns)
  let { adapter } = resolved
  let { batch } = adapter
  if (resolved.note !== null) {
    report({ message: resolved.note, kind: 'note' })
  }
  let fast = requestedFast && batch
  if (requestedFast && !batch) {
    report({
      message: `${adapter.name} has no batch mode, so fast mode runs every mutant isolated, as a run without --fast does.`,
      kind: 'note',
    })
  }
  let parallelUnits = requestedParallel && adapter.parallelUnits === true
  if (requestedParallel && !parallelUnits) {
    report({
      message: `${adapter.name} as configured has no parallel units, so each test file runs for one mutant at a time, as a run without --parallel-units does.`,
      kind: 'note',
    })
  }
  if (options.list === true || (since !== null && mutants.length === 0)) {
    let total = performance.now() - started
    return {
      timing: {
        batch: fast ? 0 : null,
        typecheck: null,
        startup: total,
        isolated: 0,
        dryRun: 0,
        total,
      },
      files:
        options.list === true ?
          files.map(file => ({ ...file, mutants: [] }))
        : files,
      incremental: runSettings.incremental && runSettings.cache,
      diagnostics: listing.diagnostics,
      mode: fast ? 'fast' : 'isolated',
      unrepeatable: fast ? [] : null,
      configHash: setup.configHash,
      mutators: setup.mutators,
      plugins: setup.plugins,
      filteredById: picked,
      runner: adapter.name,
      preset: setup.preset,
      runnerVersion: null,
      staticCost: [],
      parallelUnits,
      cache: false,
      results: [],
      listedIds,
      tests: [],
      threshold,
      runs: {},
      reports,
      since,
      root,
    }
  }
  let outputs = reports.map(({ file }) => file)
  let tree: Promise<ProjectTree | null> | null = null
  /**
   * Hashes everything under the project root once per run, for the saved dry
   * run.
   *
   * @returns The hash with the entry of every path, or null when a directory or
   *   link cannot be read.
   */
  function hashTree(): Promise<ProjectTree | null> {
    tree ??= hashProjectTree(root, outputs)
    return tree
  }
  let settings =
    !fast && !picked && since === null && runSettings.cache ?
      hashAdapterSettings(adapter)
    : null
  let snapshots: DrySnapshots | null =
    settings === null ? null : (
      {
        environment: Object.fromEntries(
          Object.keys({ ...environment, ...process.env }).map(name => [
            name,
            JSON.stringify([environment[name], process.env[name]]),
          ]),
        ),
        tree: hashTree,
        replay: null,
        settings,
      }
    )
  let shared = {
    diagnostics: listing.diagnostics,
    listed: listing.files,
    parallelUnits,
    runSettings,
    startedAt,
    listedIds,
    snapshots,
    adapter,
    options,
    started,
    reports,
    picked,
    signal,
    files,
    since,
    setup,
    fast,
  }
  /**
   * Checks the types of the survivors of a finished run, unless the run turned
   * the check off (`checkSurvivorTypes`).
   *
   * @param result - Result of the run.
   * @returns The result with its survivors checked.
   */
  async function checkTypes(result: RunResult): Promise<RunResult> {
    return runSettings.typecheck ?
        await checkSurvivorTypes(result, { report, signal, root })
      : result
  }
  signal.throwIfAborted()
  if (snapshots !== null) {
    let replayed = await replayDrySnapshot({ ...shared, snapshots })
    signal.throwIfAborted()
    if (replayed !== null) {
      return await checkTypes(replayed)
    }
    await hashTree()
  }
  signal.throwIfAborted()
  let work = await createWorkDirectory()
  let live: LivePhases = { closing: null, state: null, save: null }
  try {
    let switched: SwitchedFile[] = []
    /**
     * Asked in the same step as the start, so nothing can change the settings
     * between the two.
     */
    let unchanged =
      settings !== null && hashAdapterSettings(adapter) === settings
    let opened = await adapter.start({
      onUnitEnd:
        options.onProgress === undefined ?
          undefined
        : end => {
            if (end !== undefined && live.state !== null) {
              previewIsolatedUnit(live.state, end)
            }
            report({
              duration: end?.facts?.duration ?? end?.duration ?? null,
              unit: end?.unit ?? null,
              kind: 'unit-end',
            })
          },
      onOutput: (text, file) => {
        report({
          file: file === null ? null : getDisplayPath(file, root),
          kind: 'output',
          text,
        })
      },
      concurrency: runSettings.concurrency,
      workDirectory: work.path,
      files: switched,
      parallelUnits,
      signal,
      root,
    })
    let executed: Executed
    try {
      signal.throwIfAborted()
      if (batch) {
        assertBatchSession(opened, adapter.name)
      }
      let session = guardSession(opened, signal)
      executed = await execute({
        ...shared,
        snapshots: unchanged ? snapshots : null,
        switched,
        session,
        live,
      })
    } catch (error) {
      try {
        let closing = await closeSession(opened)
        if (signal.aborted && error === signal.reason) {
          live.closing = closing
        }
      } catch (closeError) {
        if (error === signal.reason) {
          throw closeError
        }
      }
      throw error
    }
    let closing = await closeSession(opened)
    let { result } = executed
    result = await checkTypes({
      ...result,
      diagnostics: [...result.diagnostics, ...closing],
    })
    if (snapshots !== null && !signal.aborted) {
      let saving = performance.now()
      let change = await saveDrySnapshot({
        snapshot: closing.length === 0 ? executed.snapshot : null,
        outputs: [...outputs, work.path],
        file: getDrySnapshotPath(root),
        tree: await snapshots.tree(),
        signal,
        root,
      })
      let spent = performance.now() - saving
      if (change !== null) {
        report({
          message: `Did not save the dry run for later runs, as ${change}.`,
          kind: 'note',
        })
      }
      result = {
        ...result,
        timing: {
          ...result.timing,
          isolated: result.timing.isolated + spent,
          total: result.timing.total + spent,
        },
      }
    }
    return result
  } finally {
    await work.remove()
    await saveInterrupted(live)
  }
}

/**
 * Runs the phases of a started session.
 *
 * @param context - Session, switched file list, listing and settings.
 * @param context.diagnostics - Diagnostics of the listing.
 * @param context.session - Live test runner.
 * @param context.signal - Signal that interrupts the run.
 * @param context.switched - Switched files given to the adapter, filled here.
 * @param context.adapter - Adapter of the session.
 * @param context.options - Options of the run.
 * @param context.started - Start time of the run.
 * @param context.startedAt - Start of the run in milliseconds since the epoch.
 * @param context.files - Listed files with the selected mutants.
 * @param context.listed - Listed files with all their mutants. The run hosts
 *   every pending mutant of every file that `selectRunFiles` keeps, as a run of
 *   every mutant does, and switches only the files of the selected mutants; the
 *   dry run relates tests to every file it could host, so the tests that reach
 *   a mutant do not depend on the selection. Only the files of the selected
 *   mutants report that their mutants could not be hosted.
 * @param context.listedIds - Ids of every listed mutant of the paths.
 * @param context.since - Revision of `--since` with its merge base, or null.
 * @param context.picked - Whether ids pick the mutants of the run.
 * @param context.reports - Report files the command writes after the run.
 * @param context.fast - Whether the run is in fast mode, which needs an adapter
 *   with batch mode.
 * @param context.parallelUnits - Whether isolated units of one test file may
 *   run at the same time, which needs an adapter with parallel units.
 * @param context.setup - Prepared configuration.
 * @param context.runSettings - Concurrency, threshold, try limits, incremental
 *   mode and whether the cache is on, resolved by `resolveRunSettings`.
 * @param context.live - Holder of what `runMutants` needs while the phases go
 *   on, filled here.
 * @param context.snapshots - How the run reuses and saves its dry run, or null
 *   for a run that does neither, such as one whose adapter started with other
 *   settings than it told before (`hashAdapterSettings`): the key would put its
 *   dry run under settings it did not run with. For the same reason a run does
 *   not save its dry run when the settings differ once its mutants ended, as
 *   when a wrapper sets an option in its `start`. A run that replays a saved
 *   dry run whose inputs `replayDrySnapshot` checked, with a session that runs
 *   nothing (`createSnapshotSession`), compares its key first and throws
 *   (`createDryReuseMiss`) when it differs or a mutant needs the test runner.
 * @returns Result of the run, with its dry run to save when it may be replayed.
 * @throws Error - Named `DryReuseMissError` (`createDryReuseMiss`) when a
 *   replay cannot decide the run.
 */
async function execute(context: {
  runSettings: Omit<RunSettings, 'parallelUnits' | 'fast'>
  setup: Awaited<ReturnType<typeof prepareRun>>
  snapshots: DrySnapshots | null
  since: SinceRevision | null
  options: RunMutantsOptions
  diagnostics: Diagnostic[]
  switched: SwitchedFile[]
  session: AdapterSession
  parallelUnits: boolean
  listed: FileMutants[]
  reports: ReportFile[]
  adapter: TestAdapter
  files: FileMutants[]
  signal: AbortSignal
  listedIds: string[]
  startedAt: number
  live: LivePhases
  started: number
  picked: boolean
  fast: boolean
}): Promise<Executed> {
  let { runSettings, snapshots, session, options, setup, fast } = context
  let replay = snapshots?.replay ?? null
  let { limits } = runSettings
  let { root } = setup
  let cachePath = getCachePath(root)
  let stored = runSettings.cache ? readRunCache(cachePath) : null
  let testFiles = await session.listTestFiles()
  let packageDirectory = getPackageDirectory()
  let selected = selectRunFiles(context.files, testFiles, packageDirectory)
  let runnable = selectRunFiles(context.listed, testFiles, packageDirectory)
  let diagnostics = [
    ...context.diagnostics,
    ...(session.diagnostics ?? []),
    ...selected.diagnostics,
  ]
  let frameworks = new Set(
    runnable.files.map(file => getComponentFramework(file.file)),
  )
  let built = createSwitchedFiles(runnable.files, {
    svelte: frameworks.has('svelte') ? await loadSvelteCompiler(root) : null,
    vue: frameworks.has('vue') ? await loadVueCompiler(root) : null,
  })
  let displays = new Map(selected.files.map(file => [file.absolute, file.file]))
  let absolutes = new Map(
    selected.files.map(file => [file.file, file.absolute]),
  )
  context.switched.push(
    ...built.switched.filter(entry => displays.has(entry.file)),
  )
  let hostErrors = built.diagnostics.filter(diagnostic =>
    absolutes.has(diagnostic.file!),
  )
  diagnostics.push(...hostErrors)
  let errors = new Map<string, string>()
  for (let diagnostic of hostErrors) {
    errors.set(diagnostic.file!, diagnostic.message)
  }
  let mutants = selected.files.flatMap(file => file.mutants)
  let pending = mutants.filter(mutant => mutant.status === 'Pending')
  let hosted = runnable.files
    .filter(file => displays.has(file.absolute))
    .flatMap(file => file.mutants)
    .filter(mutant => mutant.status === 'Pending')
  let related = built.switched.map(entry => entry.file)
  let key =
    snapshots === null ? null : (
      getDrySnapshotKey({
        context: {
          concurrency: runSettings.concurrency,
          parallelUnits: context.parallelUnits,
        },
        settings: snapshots.settings,
        switched: context.switched,
        adapter: context.adapter,
        related,
        limits,
        setup,
        root,
      })
    )

  if (replay !== null && replay.key !== key) {
    throw createDryReuseMiss(
      'the settings, the versions or the working directory changed',
    )
  }
  let dryStarted = performance.now()
  let dryPhase =
    replay === null ?
      await runDryPhase(session, {
        mutantFiles: new Map(
          hosted.map(mutant => [mutant.id, absolutes.get(mutant.file)!]),
        ),
        report: event => options.onProgress?.(event),
        switched: context.switched,
        repeat: fast,
        displays,
        related,
        root,
      })
    : {
        diagnostics: replay.phase.diagnostics,
        errors: new Map(replay.phase.errors),
        unrepeatableFiles: new Set<string>(),
        dry: replay.phase.dry,
        runs: 0,
      }
  if (replay === null) {
    options.onProgress?.({
      duration: performance.now() - dryStarted,
      tests: dryPhase.dry.tests.length,
      kind: 'dry-end',
    })
  }
  diagnostics.push(...dryPhase.diagnostics)
  for (let [file, message] of dryPhase.errors) {
    errors.set(file, message)
  }
  let analysis = readDryRun(dryPhase.dry, dryPhase.unrepeatableFiles)
  if (fast) {
    diagnostics.push(
      ...reportFastLimits({
        unrepeatableFiles: dryPhase.unrepeatableFiles,
        files: dryPhase.dry.files,
        analysis,
        root,
      }),
    )
  }
  let now = Date.now()
  let { warning, inputs, cache } =
    stored === null ?
      { warning: null, inputs: null, cache: null }
    : await prepareRunCache({
        saved: replay === null ? null : replay.session.inputs,
        switched: context.switched.map(entry => entry.file),
        parallelUnits: context.parallelUnits,
        incremental: runSettings.incremental,
        started: context.startedAt,
        adapter: context.adapter,
        files: runnable.files,
        dry: dryPhase.dry,
        analysis,
        session,
        stored,
        limits,
        setup,
        fast,
        root,
        now,
      })
  if (warning !== null) {
    diagnostics.push(warning)
  }
  let state = createRunState({
    workers:
      session.workers ??
      runSettings.concurrency ??
      Math.max(1, availableParallelism() - 1),
    imports: await readTestImports(
      [...analysis.testFiles.values()].map(entry => entry.file),
    ),
    parallelUnits: context.parallelUnits,
    batch: context.adapter.batch,
    report: options.onProgress,
    mutants: pending,
    analysis,
    hosted,
    limits,
    errors,
    fast,
    root,
  })
  if (dryPhase.runs > 0) {
    state.runs.dry = dryPhase.runs
  }
  state.cache = cache
  if (state.live !== null) {
    state.live.outside = new Set(dryPhase.dry.outside)
  }
  context.live.state = state
  let saving: Promise<Diagnostic | null> | null = null
  /**
   * Saves the evidence the cache of the run holds so far (`saveRunCache`),
   * unless the run had error diagnostics by now. Only a run with a cache calls
   * it.
   *
   * @param closing - What the close of the session told, if it closed.
   * @returns The warning when nothing was saved, or null.
   */
  function save(
    closing: readonly Diagnostic[] | null,
  ): Promise<Diagnostic | null> {
    return saveRunCache({
      ...(closing === null && { signal: context.signal }),
      failed: [
        ...(closing ?? []),
        ...diagnostics,
        ...state.diagnostics,
        ...context.files.flatMap(file => file.diagnostics),
      ].some(diagnostic => diagnostic.severity === 'error'),
      started: context.startedAt,
      file: cachePath,
      cache: cache!,
      root,
      now,
    })
  }
  if (cache !== null) {
    context.live.save = async closing => {
      recordFinishedUnits(state)
      await saving
      if (cache.entries.size > 0) {
        await save(closing)
      }
    }
  }
  if (fast && analysis.unrepeatable.size > 0) {
    options.onProgress?.({ message: describeUnrepeatable(state), kind: 'note' })
  }
  reuseCachedVerdicts(state, fast)

  let batchStarted = performance.now()
  if (fast) {
    assertBatchSession(session, context.adapter.name)
    await runBatchPhases(session, state)
    applyCachedUnits(state)
  }
  let isolatedStarted = performance.now()
  await runIsolatedRounds(session, state)
  markOutsideMutants(state, dryPhase.dry.outside)
  countVerdicts(state)
  diagnostics.push(...state.diagnostics)
  let regional = cache?.regional.size ?? 0
  if (regional > 0) {
    diagnostics.push({
      message:
        regional === 1 ?
          '1 mutant has cached evidence that only its region matched, which a change elsewhere may have made stale; run with --no-incremental to check it.'
        : `${regional} mutants have cached evidence that only their region matched, which a change elsewhere may have made stale; run with --no-incremental to check them.`,
      code: 'incremental-reuse',
      severity: 'warning',
      column: null,
      file: null,
      line: null,
    })
  }
  let snapshot: DrySnapshot | null = null
  if (cache !== null) {
    saving = save(null)
    /**
     * An interrupt must not wait for the save to stop the test runner. A replay
     * has none.
     */
    let skipped = await (replay === null ?
      untilAborted(saving, context.signal)
    : saving)
    if (skipped !== null) {
      diagnostics.push(skipped)
    } else if (
      snapshots !== null &&
      replay === null &&
      hashAdapterSettings(context.adapter) === snapshots.settings
    ) {
      snapshot = createDrySnapshot({
        environment: snapshots.environment,
        tree: await snapshots.tree(),
        inputs: inputs!,
        phase: dryPhase,
        key: key!,
        testFiles,
        session,
        cache,
        root,
      })
    }
  }
  let finished = performance.now()

  let result: RunResult = {
    timing: {
      batch: fast ? isolatedStarted - batchStarted : null,
      startup: dryStarted - context.started,
      isolated: finished - isolatedStarted,
      dryRun: batchStarted - dryStarted,
      total: finished - context.started,
      typecheck: null,
    },
    unrepeatable:
      fast ? [...analysis.unrepeatable].toSorted(compareCodeUnits) : null,
    incremental: runSettings.incremental && runSettings.cache,
    results: decideResults(state, mutants),
    runnerVersion: session.version ?? null,
    staticCost: computeStaticCost(state),
    parallelUnits: context.parallelUnits,
    mode: fast ? 'fast' : 'isolated',
    threshold: runSettings.threshold,
    listedIds: context.listedIds,
    runner: context.adapter.name,
    filteredById: context.picked,
    configHash: setup.configHash,
    tests: dryPhase.dry.tests,
    mutators: setup.mutators,
    reports: context.reports,
    plugins: setup.plugins,
    cache: cache !== null,
    files: selected.files,
    since: context.since,
    preset: setup.preset,
    runs: state.runs,
    diagnostics,
    root,
  }
  return { snapshot, result }
}

/**
 * Tries to decide a run from the dry run an earlier run saved (`DrySnapshot`)
 * and cached verdicts, without starting the test runner: checks its inputs
 * (`checkDrySnapshot`) before the run builds its switched files, then runs the
 * phases with the saved dry phase and a session that refuses to run anything
 * (`createSnapshotSession`), holding the events of the run back until it ends.
 * When nothing is saved, the test runner starts; when the saved dry run is
 * stale, a mutant has no valid cached verdict or the replay fails otherwise,
 * the events are dropped, a note tells why, and the test runner starts. Nothing
 * ran or was written before.
 *
 * @param context - The run as `runMutants` prepared it, without a session.
 * @returns Result of the run, or null when the test runner has to start.
 */
async function replayDrySnapshot(
  context: Omit<
    Parameters<typeof execute>[0],
    'switched' | 'session' | 'live'
  > & { snapshots: DrySnapshots },
): Promise<RunResult | null> {
  let { onProgress } = context.options
  let snapshot = await readDrySnapshot(getDrySnapshotPath(context.setup.root))
  if (snapshot === null) {
    return null
  }
  let events: RunEvent[] = []
  try {
    let stale = await checkDrySnapshot(snapshot, {
      environment: context.snapshots.environment,
      tree: context.snapshots.tree,
      root: context.setup.root,
    })
    if (stale !== null) {
      throw createDryReuseMiss(stale)
    }
    let { result } = await execute({
      ...context,
      options: {
        ...context.options,
        ...(onProgress !== undefined && {
          onProgress: event => {
            events.push(event)
          },
        }),
      },
      snapshots: { ...context.snapshots, replay: snapshot },
      live: { closing: null, state: null, save: null },
      session: createSnapshotSession(snapshot),
      switched: [],
    })
    onProgress?.({
      message:
        'Reused the dry run of an earlier run, as nothing it depended on changed, so the test runner did not start.',
      kind: 'note',
    })
    for (let event of events) {
      onProgress?.(event)
    }
    return result
  } catch (error) {
    onProgress?.({
      message:
        isDryReuseMiss(error) ?
          error.message
        : createDryReuseMiss(
            `it could not be replayed (${(error as Error).message})`,
          ).message,
      kind: 'note',
    })
    return null
  }
}

/**
 * Builds the warnings of the fast mode's heuristics: an `unrepeatable-test` for
 * every test whose two dry tries differed, or whose test file fails only when
 * each test runs twice, and a `config-overridden` for every test file with
 * tests marked concurrent, which the dry run and batch runs of fast mode run
 * one at a time.
 *
 * @param input - Dry run, its analysis and the project root.
 * @param input.unrepeatableFiles - Keys of the test files that failed only when
 *   their tests ran twice in a row.
 * @param input.files - Test files of the dry run.
 * @param input.analysis - Analysis of the dry run.
 * @param input.root - Directory display paths are relative to.
 * @returns Warnings in test file order.
 */
function reportFastLimits(input: {
  unrepeatableFiles: ReadonlySet<string>
  files: readonly DryFile[]
  analysis: DryAnalysis
  root: string
}): Diagnostic[] {
  let { unrepeatableFiles, analysis, root } = input
  let diagnostics: Diagnostic[] = []
  for (let file of input.files) {
    if (file.concurrent) {
      let display = getDisplayPath(file.file, root)
      diagnostics.push({
        message: `${display} has concurrent tests, which fast mode runs one at a time in the dry run and in batch runs; coverage and verdicts that depend on concurrency may be wrong, so run without --fast to keep them concurrent.`,
        code: 'config-overridden',
        severity: 'warning',
        file: display,
        column: null,
        line: null,
      })
    }
  }
  for (let id of analysis.unrepeatable) {
    let test = analysis.tests.get(id)!
    let display = getDisplayPath(test.file, root)
    diagnostics.push({
      message:
        unrepeatableFiles.has(getTestFileKey(test)) ?
          `"${test.name}" is in a test file that fails when each test runs twice and passes when each runs once; the mutants it reaches run isolated.`
        : `"${test.name}" gave different results in two runs without mutants; the mutants it reaches run isolated.`,
      code: 'unrepeatable-test',
      severity: 'warning',
      line: test.line,
      file: display,
      column: null,
    })
  }
  return diagnostics
}

/**
 * Keeps only the mutants given with `--mutant`, and only the files that still
 * have mutants. Ids are resolved against every listed mutant, so an id means
 * the same with and without `--since`.
 *
 * @param selection - What to select from.
 * @param selection.changed - Listed files with only the mutants `--since`
 *   selects, or every listed file.
 * @param selection.ids - Ids or unique id prefixes to keep, or undefined or
 *   empty to keep every mutant.
 * @param selection.listed - Every listed file.
 * @param selection.since - Revision of `--since`, or null.
 * @returns Files with the selected mutants.
 * @throws Error - When an id or id prefix does not name exactly one listed
 *   mutant, or names one that `--since` does not select.
 */
function selectMutants(selection: {
  since: SinceRevision | null
  ids: undefined | string[]
  changed: FileMutants[]
  listed: FileMutants[]
}): FileMutants[] {
  let { changed, listed, since, ids } = selection
  if (ids === undefined || ids.length === 0) {
    return changed
  }
  let resolved = resolveMutantIds(
    ids,
    listed.flatMap(file => file.mutants),
  )
  let selectable = new Set(
    changed.flatMap(file => file.mutants.map(mutant => mutant.id)),
  )
  for (let [index, id] of resolved.entries()) {
    if (!selectable.has(id)) {
      throw new Error(
        `Mutant "${ids[index]}" is not on a line changed since ${since!.ref}; drop --since to run it.`,
      )
    }
  }
  let wanted = new Set(resolved)
  return changed
    .map(file => ({
      ...file,
      mutants: file.mutants.filter(mutant => wanted.has(mutant.id)),
    }))
    .filter(file => file.mutants.length > 0)
}

/**
 * Describes how many tests are not repeatable and how many mutants they send to
 * the isolated path.
 *
 * @param state - State of the run after classification.
 * @returns One line of progress.
 */
function describeUnrepeatable(state: RunState): string {
  let tests = state.analysis.unrepeatable.size
  let mutants = [...state.mutants.values()].filter(
    mutant => mutant.isolatedBecause === 'unrepeatable',
  ).length
  let counted = tests === 1 ? '1 test is' : `${tests} tests are`
  let reach = tests === 1 ? 'it reaches' : 'they reach'
  return mutants === 1 ?
      `${counted} not repeatable; the 1 mutant ${reach} runs isolated.`
    : `${counted} not repeatable; the ${mutants} mutants ${reach} run isolated.`
}

/**
 * Reuses the verdicts of earlier runs before anything runs: in fast mode,
 * cached batch evidence first (`applyCachedBatch`), then cached isolated
 * evidence (`applyCachedUnits`), then a note that counts the mutants the cache
 * decided.
 *
 * @param state - State of the run with its cache, updated in place.
 * @param fast - Whether the run is in fast mode, which also reuses cached batch
 *   evidence.
 */
function reuseCachedVerdicts(state: RunState, fast: boolean): void {
  if (fast) {
    applyCachedBatch(state)
  }
  applyCachedUnits(state)
  let cached = [...state.mutants.values()].filter(
    mutant => mutant.cached,
  ).length
  if (cached > 0) {
    state.report({
      message:
        cached === 1 ?
          `Reused a cached verdict for 1 of ${state.mutants.size} mutants.`
        : `Reused cached verdicts for ${cached} of ${state.mutants.size} mutants.`,
      kind: 'note',
    })
  }
}

/**
 * Closes the session of a run.
 *
 * @param session - Session the adapter started.
 * @returns What the adapter tells of the stop of the test runner, if anything.
 */
async function closeSession(session: AdapterSession): Promise<Diagnostic[]> {
  let told: unknown = await session.close()
  return Array.isArray(told) ? (told as Diagnostic[]) : []
}

/**
 * Saves the evidence of an interrupted run, if it has any. A failure, as of a
 * check that cannot finish, saves nothing and leaves the cache file as it was:
 * the run ends by its interrupt either way.
 *
 * @param live - What the phases of the run left.
 */
async function saveInterrupted(live: LivePhases): Promise<void> {
  if (live.closing === null) {
    return
  }
  try {
    await live.save?.(live.closing)
  } catch {}
}
