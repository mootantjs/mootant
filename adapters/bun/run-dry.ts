import path from 'node:path'

import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { BunOutcome } from './types/bun-outcome'
import type { BunHandle } from './types/bun-handle'

import { getDisplayPath } from '../../core/run/get-display-path'
import { compareCodeUnits } from '../../core/compare-code-units'
import { describeEarlyEnd } from '../shared/describe-early-end'
import { writeSwitchPlan } from '../shared/write-switch-plan'
import { selectDryFiles } from '../shared/select-dry-files'
import { findWholeRunFiles } from './find-whole-run-files'
import { collectBunInputs } from './collect-bun-inputs'
import { mapMutantFiles } from './map-mutant-files'
import { listBunModules } from './list-bun-modules'
import { getDryDeadline } from './get-dry-deadline'
import { runInPool } from '../shared/run-in-pool'
import { getChildPath } from './get-child-path'
import { buildDryFile } from './build-dry-file'
import { runBunFile } from './run-bun-file'
import { readBunRun } from './read-bun-run'

/**
 * How a test can load a file past the plugin that switches it.
 */
const CAUSES =
  'as a plugin of the project reads it in a way of its own, no plugin compiles it, bun build made it, or its name has a colon or a query that Bun asks no plugin about'

/**
 * Runs test files without a mutant, each in a process of its own, each test
 * once, with the session's processes at once (`runInPool`), and reads the sites
 * that each test and each file evaluated. With instrumentation the switched
 * files are written from the context into the session's switch plan first; the
 * core takes a file that breaks tests out of the context and asks again.
 * Without it the processes switch nothing. Selected files all run and are
 * reported. Otherwise the test files that may load a related file run, at first
 * all of them (`selectDryFiles`), and those that loaded one are reported, with
 * those that hung or failed to load, which may have stopped before. A watchdog
 * stops a process past the request's budgets (`getDryDeadline`).
 *
 * A switched file whose original text ran in a test is told to the core: when
 * no test ran the switched text, in `unserved`, else its mutants are in
 * `outside`, as the test with the original could have noticed one that all
 * others miss. Then closing the session gives a warning too. A first run also
 * notes which switched files load in processes and workers of the tests, but a
 * run of selected files does not, as they may have failed for that: a few
 * programs do not start with the preload it takes.
 *
 * When test files fail without switched files as they failed with them, the
 * project's whole suite runs once, and the files that pass there stop the run
 * (`findWholeRunFiles`).
 *
 * @param handle - Live session.
 * @param request - Test files or related files, budgets and whether to serve
 *   switched texts.
 * @returns Tests with their tries, test files and what became of the switched
 *   files.
 * @throws {Error} When the request asks for every test twice in a row, when a
 *   process ended before mootant's preload ran or loaded a switched file before
 *   it, when mootant cannot read what Bun tells of the tests, and when files
 *   that fail without switched files pass in the project's whole run.
 * @throws The reason of the context's signal once it aborted.
 */
export async function runDry(
  handle: BunHandle,
  request: DryRunRequest,
): Promise<DryRunResult> {
  if (request.repeat) {
    throw new Error(
      'The bun adapter runs each test once; it cannot try tests twice in a row.',
    )
  }
  let { runtime, context, state } = handle
  let { root } = context
  let plan = writeSwitchPlan(
    path.join(
      context.workDirectory,
      request.instrumented ? 'switched' : 'plain',
    ),
    request.instrumented ? context.files : [],
  )
  if (request.instrumented) {
    state.plan = plan
  }
  let files = selectDryFiles(request, handle.order, state.modules).toSorted(
    compareCodeUnits,
  )
  let outcomes = await runInPool(
    files.map(file => ({
      run: () => runUnit(handle, { request, plan, file }),
      key: file,
    })),
    handle.workers,
  )
  let result: DryRunResult = {
    mismatched: [],
    unserved: [],
    outside: [],
    served: [],
    files: [],
    tests: [],
    hung: [],
  }
  let mismatched = new Set<string>()
  let served = new Set<string>()
  for (let [index, outcome] of outcomes.entries()) {
    let file = files[index]!
    let { records } = outcome
    let run = readBunRun(outcome, file)
    if (run.odd !== null && !outcome.hung) {
      throw new Error(
        `mootant cannot read what Bun ${runtime.version} tells of ${getDisplayPath(file, root)}: ${run.odd}. Its verdicts would be wrong, so the run stops.`,
      )
    }
    let report = buildDryFile(outcome, run, {
      timeouts: request.timeouts,
      root,
      file,
    })
    let modules = listBunModules(records, path.dirname(runtime.unitConfig))
    state.modules.set(file, modules)
    if (
      report.entry.loadFailed ||
      report.tests.some(({ tries }) => tries[0]!.failed)
    ) {
      report.entry.dependencies = [...new Set([...modules, file])].toSorted(
        compareCodeUnits,
      )
    } else {
      Object.assign(report.entry, collectBunInputs(handle, records, file))
    }
    for (let record of records) {
      if (record.kind === 'served') {
        served.add(record.file)
      } else if (record.kind === 'mismatched') {
        mismatched.add(record.file)
      } else if (record.kind === 'child' && !state.children.has(record.file)) {
        state.children.set(record.file, file)
      }
    }
    if (request.instrumented) {
      let end = records.find(record => record.kind === 'end')
      let past = end?.past.filter(source => !mismatched.has(source))
      state.dry.set(file, {
        whole:
          end?.writes === true ||
          run.tests.some(
            test => test.live?.failed === true && test.outcome !== 'failed',
          ),
        time: outcome.exited - outcome.spawned,
        nodeTest: end?.nodeTest === true,
        tests: report.tests,
        entry: report.entry,
        code: outcome.code,
        past: past ?? [],
      })
    }
    if (
      request.files === null &&
      report.hung === null &&
      !report.entry.loadFailed &&
      request.related.every(related => !modules.has(related))
    ) {
      continue
    }
    result.files.push(report.entry)
    result.tests.push(...report.tests)
    if (report.hung !== null) {
      result.hung.push(report.hung)
    }
  }
  if (request.instrumented) {
    for (let source of served) {
      state.served.add(source)
    }
    tellPastFiles(handle, result)
  }
  result.mismatched = [...mismatched].toSorted(compareCodeUnits)
  result.served = [...served].toSorted(compareCodeUnits)
  await findWholeRunFiles(handle, request, result)
  return result
}

/**
 * Adds to the result of a dry run the switched files whose original text ran in
 * a test of the session, and keeps a warning for each one whose switched text
 * ran too.
 *
 * @param handle - Live session.
 * @param result - Result of the dry run, added to.
 */
function tellPastFiles(handle: BunHandle, result: DryRunResult): void {
  let { context, state } = handle
  let tests = new Map<string, string>()
  for (let [test, { past }] of state.dry) {
    for (let source of past) {
      tests.set(source, tests.get(source) ?? test)
    }
  }
  let mixed = new Set<string>()
  for (let source of [...tests.keys()].toSorted(compareCodeUnits)) {
    let display = getDisplayPath(source, context.root)
    let testDisplay = getDisplayPath(tests.get(source)!, context.root)
    if (state.served.has(source)) {
      let message = `${testDisplay} loads ${display} past mootant, ${CAUSES}, while other imports load it switched.`
      mixed.add(source)
      state.warnings.set(message, {
        code: 'never-served',
        severity: 'warning',
        file: display,
        column: null,
        line: null,
        message,
      })
    } else {
      result.unserved!.push({
        reason: `${testDisplay} loads it past mootant, ${CAUSES}`,
        file: source,
      })
    }
  }
  let files = context.files.filter(({ file }) => mixed.has(file))
  result.outside = [...mapMutantFiles(files).keys()].toSorted(compareCodeUnits)
}

/**
 * Runs a test file of a dry run in a process of its own, with no mutant, no hit
 * limit and no bail.
 *
 * @param handle - Live session.
 * @param input - Request, switch plan and test file.
 * @param input.request - Request of the dry run.
 * @param input.plan - Absolute path of the switch plan.
 * @param input.file - Absolute path of the test file.
 * @returns What the process left behind.
 * @throws {Error} When the process ended before mootant's preload ran, and when
 *   it had loaded a switched file by then.
 */
async function runUnit(
  handle: BunHandle,
  input: { request: DryRunRequest; plan: string; file: string },
): Promise<BunOutcome> {
  let { instrumented, timeouts, files } = input.request
  let { plan, file } = input
  let { context } = handle
  let outcome = await runBunFile(handle, {
    recorder:
      instrumented && files === null ? getChildPath('record-child') : null,
    deadline: watch => getDryDeadline(watch, timeouts),
    hitLimit: null,
    nodeTest: true,
    mutant: null,
    bail: false,
    mode: 'dry',
    only: null,
    plan,
    file,
  })
  context.onUnitEnd?.()
  let display = getDisplayPath(file, context.root)
  let start = outcome.records.find(record => record.kind === 'start')
  if (start === undefined) {
    let ending = describeEarlyEnd(outcome, { limit: timeouts.file, display })
    let { reason } = outcome.errors
    throw new Error(reason === null ? ending : `${ending} Bun says: ${reason}`)
  }
  let [early] = start.early
  if (early !== undefined) {
    throw new Error(
      `${getDisplayPath(early, context.root)} loads before mootant in ${display}, so mootant cannot switch its mutants.`,
    )
  }
  return outcome
}
