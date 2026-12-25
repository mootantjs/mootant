import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { BunOutcome } from './types/bun-outcome'
import type { BunRecord } from './types/bun-record'
import type { BunTest } from './types/bun-run'

import { getTestId } from '../shared/get-test-id'
import { readBunRun } from './read-bun-run'

/**
 * What the caller knows of a unit.
 */
interface UnitDetails {
  /**
   * Whether the dry run of any test file reached the mutant outside tests.
   */
  isStatic: boolean

  /**
   * Absolute path of the file of the mutant.
   */
  source: string

  /**
   * Id of the mutant.
   */
  mutant: string

  /**
   * Whether the test file ended with 0 in the dry run.
   */
  quiet: boolean

  /**
   * Whether a spare process, started before, ran the unit.
   */
  spare: boolean

  /**
   * Index of the unit in the plan.
   */
  unit: number

  /**
   * Project root.
   */
  root: string

  /**
   * Absolute path of the test file.
   */
  file: string
}

/**
 * What a unit told of its mutant: its facts (`facts`); that it has to run again
 * without a bail (`rerun`); nothing that can be pinned on the mutant
 * (`inconclusive`); or results that mootant cannot read, with the reason as the
 * end of a sentence (`unreadable`).
 */
type BunUnitReport =
  | { facts: IsolatedFacts; kind: 'facts' }
  | { kind: 'unreadable'; reason: string }
  | { kind: 'inconclusive' }
  | { kind: 'rerun' }

/**
 * What stands in the facts for Bun's own words about a hook that ran out of
 * time, which speak of a test.
 */
const HOOK_LIMIT = 'A suite hook ran out of its time limit.'

/**
 * Report of a unit that tells nothing of its mutant.
 */
const INCONCLUSIVE: BunUnitReport = { kind: 'inconclusive' }

/**
 * Builds the facts of an isolated unit from what its process left behind, or
 * none when nothing it left can be pinned on the mutant, which makes the core
 * plan the unit once more and then read `Error`, where a false kill would raise
 * the score with no word. An active mutant changes nothing before its site
 * first returns true, so whatever failed before that failed without it.
 *
 * The unit has no facts, in this order: when mootant's preload never got the
 * unit, or the original text ran (`isTelling`); when report and records
 * contradict each other (`readBunRun`); when the bail fired for a test that no
 * whole report calls failed, such as `test.failing`, since what the skipped
 * tests left undone can fail, stop or hang the process; when the process did
 * not run to its end, unless the mutant was reached, which makes it a hang or a
 * crash; when some failures cannot be placed before or after the reach
 * (`findEarly`); when something failed, but nothing after the reach, with a
 * mutant that the dry run reached outside tests, since for such a one the core
 * reads any load error as a kill, takes every test for reached and settles for
 * a unit that never reached it; when something failed outside tests and
 * everything that failed did so before the reach, since the core reads that
 * with the reach of the whole unit, unless the test file or a preload did not
 * load, which counts as a load error of a unit that never reached the mutant;
 * and when nothing failed and the test file ends with 0 without a mutant, but
 * the process did not, and the project had set another exit code before the
 * reach, or a mutant that the dry run reached outside tests was never reached.
 *
 * In the facts, tests that failed before the reach stand first, as the core
 * takes every test after a reached one for reached; for a mutant reached
 * outside tests they are left out, as it takes every test of such a unit for
 * reached. A process that ends with another code than 0 although no test failed
 * has a hook error, if the test file ends with 0 without a mutant.
 *
 * @param outcome - What the process left behind.
 * @param unit - Unit, its test file, the project root and how it ran.
 * @returns Facts of the unit, or why there are none.
 */
export function buildIsolatedFacts(
  outcome: BunOutcome,
  unit: UnitDetails,
): BunUnitReport {
  let { records, cases, code, hung } = outcome
  let start = records.find(record => record.kind === 'start')
  let reach = findReach(records)
  let reached = reach !== undefined
  if (start === undefined || !isTelling(records, unit.source, reached)) {
    return INCONCLUSIVE
  }
  let ended = !hung && cases !== null
  let { failures, unloaded, tests, odd } = readBunRun(outcome, unit.file)
  if (ended && odd !== null) {
    return { kind: 'unreadable', reason: odd }
  }
  let bail = records.find(record => record.kind === 'bail')
  if (
    bail !== undefined &&
    failures.every(test => test.live?.seq !== bail.seq)
  ) {
    return { kind: 'rerun' }
  }
  let facts = createFacts(outcome, unit, { start: start.time, reached })
  if (!ended) {
    facts.incomplete = hung ? 'hang' : 'crash'
    return reached ? { kind: 'facts', facts } : INCONCLUSIVE
  }
  let early = findEarly(failures, outcome.errors, reached)
  if (early === null) {
    return {
      reason: 'failures whose headings on standard error are missing',
      kind: 'unreadable',
    }
  }
  if (
    early.size > 0 &&
    early.size === failures.length &&
    (unit.isStatic ||
      (reached && !unloaded && failures.some(test => test.kind !== 'test')))
  ) {
    return INCONCLUSIVE
  }
  if (unloaded) {
    let late = failures.find(test => !early.has(test))
    facts.loadError = (late ?? failures[0]!).message
    facts.reached = late !== undefined
    return { kind: 'facts', facts }
  }
  let counted = failures.filter(test => !reached || !early.has(test))
  let hooks = counted.filter(test => test.kind === 'hook')
  let hook = hooks.find(test => test.timedOut) ?? hooks[0]
  if (hook !== undefined) {
    facts.hookError = hook.timedOut ? HOOK_LIMIT : hook.message
    facts.timedOut = hook.timedOut
  }
  facts.strays = counted
    .filter(test => test.kind === 'error')
    .map(test => test.message!)
  if (code !== 0 && unit.quiet && failures.length === 0) {
    if ((!reached && unit.isStatic) || Number(reach?.exitCode ?? 0) !== 0) {
      return INCONCLUSIVE
    }
    let how = outcome.signal ?? `exit code ${code}`
    facts.hookError = `The test process ended with ${how} though no test failed.`
  }
  facts.tests = listTestFacts(tests, early, unit)
  return { kind: 'facts', facts }
}

/**
 * Lists the facts of the tests, those that failed before the reach first, or
 * without them for a mutant reached outside tests.
 *
 * @param tests - Tests of the process, with what else failed.
 * @param early - Failures from before the reach.
 * @param unit - Mutant, test file and root of the unit.
 * @returns One entry per test, without the hooks and errors.
 */
function listTestFacts(
  tests: readonly BunTest[],
  early: ReadonlySet<BunTest>,
  { isStatic, mutant, root, file }: UnitDetails,
): IsolatedFacts['tests'] {
  let first = isStatic ? [] : [...early]
  return [...first, ...tests.filter(test => !early.has(test))]
    .filter(test => test.kind === 'test')
    .map(test => {
      let failed = test.outcome === 'failed'
      return {
        reached: failed ? !early.has(test) : test.live!.reached,
        message: failed ? test.message : null,
        skipped: test.outcome === 'skipped',
        test: getTestId(root, file, test),
        hits: test.live?.hits ?? 0,
        duration: test.duration,
        timedOut: test.timedOut,
        covers: null,
        strays: [],
        failed,
        mutant,
      }
    })
}

/**
 * Starts the facts of a unit with its times and hits, nothing failed so far.
 *
 * @param outcome - What the process left behind.
 * @param unit - Id of the unit, and whether a spare process ran it.
 * @param run - What its records tell.
 * @param run.reached - Whether the mutant was reached.
 * @param run.start - Time the unit began, on the clock of the outcome.
 * @returns Facts of a unit that passed.
 */
function createFacts(
  outcome: BunOutcome,
  unit: UnitDetails,
  run: { reached: boolean; start: number },
): IsolatedFacts {
  let { records, spawned, exited } = outcome
  let end = records.find(record => record.kind === 'end')
  return {
    hits: records.reduce((most, record) => {
      if (record.kind === 'end') {
        return Math.max(most, record.total)
      }
      return 'hits' in record ? Math.max(most, record.hits) : most
    }, 0),
    startup: unit.spare ? 0 : Math.max(0, run.start - spawned),
    duration: Math.max(0, (end?.ended ?? exited) - run.start),
    reached: run.reached,
    incomplete: null,
    unit: unit.unit,
    loadError: null,
    hookError: null,
    timedOut: false,
    strays: [],
    tests: [],
  }
}

/**
 * Finds the failures from before the reach, all of them without one. The record
 * of a test tells whether it failed after the reach, as long as it agrees with
 * the report. Any other failure, such as that of a suite hook, has its place
 * among those that Bun prints as they happen, before or after the marker of the
 * reach (`readBunErrors`).
 *
 * @param failures - Failures in the order Bun printed them.
 * @param errors - What it printed.
 * @param reached - Whether the mutant was reached.
 * @returns The early ones, or null when some cannot be placed, as Bun printed
 *   fewer than its report has.
 */
function findEarly(
  failures: readonly BunTest[],
  errors: BunOutcome['errors'],
  reached: boolean,
): Set<BunTest> | null {
  if (!reached) {
    return new Set(failures)
  }
  if (
    failures.length > errors.count &&
    failures.some(test => !isPlaced(test))
  ) {
    return null
  }
  return new Set(
    failures.filter((test, index) =>
      isPlaced(test) ? !test.live!.reached : index < errors.early,
    ),
  )
}

/**
 * Tells whether a unit can say something of its mutant: not when the text of a
 * switched file on the disk changed, nor when the mutant was never reached
 * although its file ran with its original text or the site evaluations passed
 * the hit limit.
 *
 * @param records - Records of the process.
 * @param source - Absolute path of the file of the mutant.
 * @param reached - Whether the mutant was reached.
 * @returns Whether it can.
 */
function isTelling(
  records: readonly BunRecord[],
  source: string,
  reached: boolean,
): boolean {
  return records.every(
    record =>
      record.kind !== 'mismatched' &&
      (reached ||
        (record.kind !== 'crossed' &&
          (record.kind !== 'end' || !record.past.includes(source)))),
  )
}

/**
 * Finds where the mutant was reached. A reach in a listener of the exit comes
 * after what ended the process and does not count.
 *
 * @param records - Records of the process.
 * @returns The record of the reach, or undefined without one.
 */
function findReach(
  records: readonly BunRecord[],
): Extract<BunRecord, { kind: 'reached' }> | undefined {
  let exit = records.findIndex(record => record.kind === 'exit')
  return records
    .slice(0, exit === -1 ? records.length : exit)
    .find(record => record.kind === 'reached')
}

/**
 * Tells whether the record of a failure places it before or after the reach:
 * not when it has none, nor when the test had neither failed nor reached the
 * mutant as its record was written, as with a fixture whose teardown fails.
 *
 * @param failure - A failure of the unit.
 * @returns Whether its record tells.
 */
function isPlaced(failure: BunTest): boolean {
  return failure.live?.failed === true || failure.live?.reached === true
}
