import { mkdirSync } from 'node:fs'
import path from 'node:path'

import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type {
  IsolatedUnit,
  IsolatedPlan,
} from '../../types/adapter/isolated-plan'
import type { TryLimits } from '../../types/adapter/try-limits'
import type { WorkerSlot } from './types/worker-slot'
import type { JestHandle } from './types/jest-handle'
import type { UnitQueue } from './types/unit-queue'

import { collectJestDependencies } from './collect-jest-dependencies'
import { getTestFileKey } from '../../core/run/get-test-file-key'
import { shareDependencies } from '../shared/share-dependencies'
import { listTellingTries } from '../shared/list-telling-tries'
import { keepLateTransforms } from './keep-late-transforms'
import { buildIsolatedFacts } from './build-isolated-facts'
import { addLateTransforms } from './add-late-transforms'
import { getUnitDeadline } from './get-unit-deadline'
import { createUnitQueue } from './create-unit-queue'
import { checkRepeatable } from './check-repeatable'
import { runInPool } from '../shared/run-in-pool'
import { runOnWorker } from './run-on-worker'

/**
 * Completes the facts of units whose chain is over and hands them on.
 */
interface FactsReport {
  /**
   * Completes the facts the checks left, once what runs now has ended, and
   * hands them on.
   *
   * @param units - Facts of the units of a chain or of all slots.
   * @returns The final facts.
   */
  finish(units: readonly IsolatedFacts[]): Promise<IsolatedFacts[]>

  /**
   * Runs a unit or a check, which counts as running until it ends.
   *
   * @param run - Starts it.
   * @returns What it gives.
   */
  track<Result>(run: () => Promise<Result>): Promise<Result>
}

/**
 * A unit of a plan with what its run needs of it.
 */
interface PlannedUnit {
  /**
   * Mutant, test file, project and limits from the plan.
   */
  unit: IsolatedUnit

  /**
   * Index of the unit in the plan.
   */
  index: number

  /**
   * Mutant, test file and project name joined with a zero character.
   */
  key: string
}

/**
 * How a unit of a chain runs.
 */
interface UnitAttempt {
  /**
   * Unit with its index and key in the plan.
   */
  planned: PlannedUnit

  /**
   * Whether this unit had no facts before.
   */
  retrying: boolean

  /**
   * Whether this is a clean attempt.
   */
  clean: boolean
}

/**
 * A unit of a chain that ran.
 */
interface RanUnit extends UnitAttempt {
  /**
   * Facts of the unit, or null.
   */
  facts: IsolatedFacts | null
}

/**
 * Runs the units of a plan on the workers of the session, each from the start
 * of its test file with its mutant active. Every plan starts on a drained pool,
 * so that no warm state crosses plans. The units of a test file run as one
 * chain, in plan order, holding one slot, and chains of one file never overlap,
 * whatever project they are in, unless the session has parallel units
 * (`runAtOnce`). Even then a unit that had no facts waits for all others and
 * runs in a chain, as another run of its test file may have failed it before it
 * reached its mutant, and would again. The limits of a unit reach the worker as
 * they are, and a test's own timeout stays: a clamp that fires before the reach
 * would read as not covered. The facts of a unit keep only the tries that can
 * change its verdict (`listTellingTries`). Once every chain ended, each unit
 * with inputs also depends on what the transformers, the test environments, the
 * test runners and the projects' own resolvers read so far in isolated units
 * and checks but in no dry run (`state.lateTransforms`), as for a module only
 * mutants load: a warm worker transforms the module once, so a later unit that
 * loads it reads none of that, and on another worker Jest's disk cache may
 * spare `process`. `onUnitFacts` gets the facts of a chain as it ends, with
 * what was read until then, which is all they can depend on
 * (`createFactsReport`); those of units that run at once when all of them
 * ended.
 *
 * @param handle - Live session.
 * @param plan - Units to run.
 * @param onUnitFacts - Takes the final facts of a unit, if given.
 * @returns Facts of the units that have them; the core plans the others once
 *   more.
 * @throws {Error} When the pool is closed, a worker cannot start, an out file
 *   cannot be made, or a test file fails when it runs again without mutants, in
 *   which case no other chain starts.
 */
export async function runIsolated(
  handle: JestHandle,
  plan: IsolatedPlan,
  onUnitFacts?: (facts: IsolatedFacts) => void,
): Promise<IsolatedResult> {
  let { directory, state, pool } = handle
  mkdirSync(path.join(directory, 'out'), { recursive: true })
  await pool.discardAll()
  let spread = new Map<string, PlannedUnit[]>()
  let chains = new Map<string, PlannedUnit[]>()
  for (let [index, unit] of plan.units.entries()) {
    let key = [unit.mutant, unit.file, unit.project].join('\0')
    let mayMeet =
      handle.parallelUnits &&
      !state.alone.has(unit.file) &&
      !state.noFacts.has(key)
    let files = mayMeet ? spread : chains
    let units = files.get(unit.file) ?? []
    units.push({ index, unit, key })
    files.set(unit.file, units)
  }
  let report = createFactsReport(state, onUnitFacts)
  let atOnce = await report.finish(await runAtOnce(handle, spread))
  let inChains = await runInPool(
    [...chains].map(([file, chain]) => ({
      run: async () => {
        let facts = await runChain(handle, chain, report)
        /**
         * Not awaited here, as the slot is free for the next chain.
         */
        return { finished: report.finish(facts) }
      },
      key: file,
    })),
    pool.size,
  )
  let finished = await Promise.all(inChains.map(chain => chain.finished))
  return {
    units: addLateTransforms(
      [...atOnce, ...finished.flat()],
      state.lateTransforms,
    ),
  }
}

/**
 * Runs one unit. A unit with no facts leaves its worker out, since what it met
 * may still be there. A worker that ran out of memory raises the cap of later
 * workers, with a reach or not, so warm workers stop dying of it. Tests get the
 * console plain Jest gives their project: a test may read what one that writes
 * at once wrote, and one that keeps what tests print formats it as they call
 * it, which can throw. Facts tell what the unit read, as a dry file does
 * (`collectJestDependencies`), with the variables the code read. What its
 * transformers, test environment, test runner and own resolver read that no dry
 * run's did joins `state.lateTransforms` (`keepLateTransforms`), facts or not,
 * as a module they gave stays in Jest's disk cache.
 *
 * @param handle - Live session.
 * @param slot - Slot the chain holds.
 * @param attempt - What to run and how.
 * @returns The attempt with the facts of the unit, or null.
 * @throws {Error} When the unit cannot run.
 */
async function runIsolatedUnit(
  handle: JestHandle,
  slot: WorkerSlot,
  attempt: UnitAttempt,
): Promise<RanUnit> {
  let { directory, consoles, projects, context, state, heap, pool, root } =
    handle
  let { retrying, planned, clean } = attempt
  let { index, unit, key } = planned
  let { project, mutant, limits, file } = unit
  let input = {
    unit: index,
    retrying,
    project,
    mutant,
    limits,
    clean,
    root,
    file,
  }
  state.units += 1
  let outcome = await runOnWorker(pool, slot, {
    unit: {
      project: projects.find(({ name }) => name === project)!.config.id,
      out: path.join(directory, 'out', `${state.units}.jsonl`),
      console: consoles.get(project)!,
      hitLimit: limits.hitLimit,
      plan: state.plan,
      mutant,
      file,
    },
    deadline: (records, sent) => getUnitDeadline(records, sent, limits),
    discardWhen: ended => buildIsolatedFacts(ended, input) === null,
    clean,
  })
  let facts = buildIsolatedFacts(outcome, input)
  if (outcome.outOfMemory !== null) {
    heap.raise(outcome.outOfMemory)
  }
  keepLateTransforms(state, outcome.records)
  if (facts === null) {
    state.noFacts.add(key)
  } else {
    facts.tests = listTellingTries(facts)
    let dependencies = collectJestDependencies(outcome.records, file)
    let finish = outcome.records.find(record => record.kind === 'finish')
    let known = state.dependencies.get(getTestFileKey(unit))
    facts.inputs =
      dependencies === null ? null : (
        {
          dependencies: shareDependencies(dependencies, known),
          environment: finish!.variables,
        }
      )
  }
  context.onUnitEnd?.(facts === null ? { unit: index } : { unit: index, facts })
  return { ...attempt, facts }
}

/**
 * Runs the units of one test file on one slot, one after another: those that
 * had no facts, as clean attempts; the others, warm; then the check of the
 * units that were not a clean pass, by project and file, on this slot, so that
 * it meets the worker the kills ran on, or its replacement, and what a test
 * keeps per `JEST_WORKER_ID`. Once the check says a file only failed on warm
 * state or a flake, every warm unit of the chain loses its facts and runs clean
 * next time, passes too: what failed the file may have let a mutant pass, such
 * as a property of an object a core module holds, which no guard sees, and the
 * units of the file in another project ran on the same worker. Clean units
 * stand. What a unit leaves in its worker that fails no file of the chain on
 * the worker the check meets, as a worker gone before the check held it, may
 * still sway the verdict of a later unit there: plain Jest gives each mutant a
 * process of its own, and `freshWorkers` does too.
 *
 * @param handle - Live session.
 * @param chain - Units of the test file, in plan order.
 * @param report - Report that tracks what runs.
 * @returns Facts of the units that have them and that the check left.
 * @throws {Error} When a unit cannot run, or the test file fails when it runs
 *   again without mutants.
 */
async function runChain(
  handle: JestHandle,
  chain: readonly PlannedUnit[],
  report: FactsReport,
): Promise<IsolatedFacts[]> {
  let { freshWorkers, state, pool } = handle
  let attempts: UnitAttempt[] = [
    ...chain
      .filter(({ key }) => state.noFacts.has(key))
      .map(planned => ({ retrying: true, clean: true, planned })),
    ...chain
      .filter(({ key }) => !state.noFacts.has(key))
      .map(planned => ({ clean: freshWorkers, retrying: false, planned })),
  ]
  let slot = pool.take()
  try {
    let ran = await runInPool(
      attempts.map(attempt => ({
        run: () => report.track(() => runIsolatedUnit(handle, slot, attempt)),
        key: attempt.planned.key,
      })),
      1,
    )
    let evidence = ran.filter(
      ({ planned, facts }) => !isCleanPass(facts, planned.unit.limits),
    )
    let warm = await report.track(() =>
      checkRepeatable(handle, slot, listTargets(evidence)),
    )
    let takenBack = warm.size > 0 ? ran.filter(({ clean }) => !clean) : []
    for (let { planned } of takenBack) {
      state.noFacts.add(planned.key)
    }
    return ran
      .filter(unit => !takenBack.includes(unit))
      .flatMap(({ facts }) => facts ?? [])
  } finally {
    pool.release(slot)
  }
}

/**
 * Runs units from the queue on one slot until none waits, then checks every
 * test file the slot ran. A file whose check fails first and then passes joins
 * `state.alone`.
 *
 * @param handle - Live session with parallel units.
 * @param queue - Units that wait, which all slots share.
 * @returns The units the slot ran.
 * @throws {Error} When a unit cannot run, or a test file fails when it runs
 *   again without mutants.
 */
async function runSlot(
  handle: JestHandle,
  queue: UnitQueue<PlannedUnit>,
): Promise<RanUnit[]> {
  let { state, pool } = handle
  let slot = pool.take()
  let ran: RanUnit[] = []
  try {
    for (let planned of queue.take()) {
      let attempt = { retrying: false, clean: true, planned }
      // eslint-disable-next-line no-await-in-loop -- A slot runs one unit at a time, and takes the next once it is free.
      ran.push(await runIsolatedUnit(handle, slot, attempt))
    }
    let targets = listTargets(ran)
    let failed = await checkRepeatable(handle, slot, targets)
    for (let target of targets) {
      if (failed.has(getTestFileKey(target))) {
        state.alone.add(target.file)
      }
    }
    return ran
  } catch (error) {
    queue.stop()
    throw error
  } finally {
    pool.release(slot)
  }
}

/**
 * Runs the units of test files that may run several times at once, on every
 * slot of the session, each unit on a new worker. What a mutant leaves in a
 * process so reaches no other unit, but units of one file that share a fixed
 * file, port or database may still disturb each other. So every slot ends with
 * a check of all it ran, by project and file, passes too, while other slots may
 * still run the same files. A file that fails its check on one slot and then
 * passes there loses the facts of its units on every slot, in every project:
 * the core plans them once more, and from then on the units of that file run as
 * a chain, one after another.
 *
 * @param handle - Live session with parallel units.
 * @param files - Units of each test file, in plan order, by its path.
 * @returns Facts of the units that have them and that the checks left.
 * @throws {Error} When a unit cannot run, in which case no other unit starts,
 *   or a test file fails when it runs again without mutants.
 */
async function runAtOnce(
  handle: JestHandle,
  files: ReadonlyMap<string, readonly PlannedUnit[]>,
): Promise<IsolatedFacts[]> {
  let { state, pool } = handle
  let units = [...files.values()].flat()
  let queue = createUnitQueue(files)
  let slots = await runInPool(
    Array.from({ length: Math.min(pool.size, units.length) }, (_, index) => ({
      run: () => runSlot(handle, queue),
      key: String(index),
    })),
    pool.size,
  )
  let ran = slots.flat()
  let takenBack = ran.filter(({ planned: { unit } }) =>
    state.alone.has(unit.file),
  )
  for (let unit of takenBack) {
    state.noFacts.add(unit.planned.key)
  }
  return ran
    .filter(unit => !takenBack.includes(unit))
    .flatMap(({ facts }) => facts ?? [])
}

/**
 * Creates the report of the facts of a plan. Facts are final once the check of
 * their chain left them and what was running then ended too: a unit may have
 * got a module from Jest's disk cache that a unit or check still running on
 * another worker had transformed, and what that transform read is known only
 * when it ends (`state.lateTransforms`). What starts later cannot matter.
 *
 * @param state - State of the session, whose late transforms grow meanwhile.
 * @param onUnitFacts - Takes the facts of a unit, if given.
 * @returns Functions that note what runs and complete facts.
 */
function createFactsReport(
  state: Pick<JestHandle['state'], 'lateTransforms'>,
  onUnitFacts: ((facts: IsolatedFacts) => void) | undefined,
): FactsReport {
  let running = new Set<Promise<unknown>>()
  return {
    finish: async units => {
      await Promise.allSettled(running)
      let finished = addLateTransforms(units, state.lateTransforms)
      for (let facts of finished) {
        onUnitFacts?.(facts)
      }
      return finished
    },
    track: async run => {
      let job = run()
      running.add(job)
      try {
        return await job
      } finally {
        running.delete(job)
      }
    },
  }
}

/**
 * Tells whether what a unit gave says nothing failed.
 *
 * @param facts - Facts of the unit, or null.
 * @param limits - Limits of the unit.
 * @returns Whether it has facts, ended, and neither its file nor a test failed,
 *   timed out or ran past the hit limit.
 */
function isCleanPass(facts: IsolatedFacts | null, limits: TryLimits): boolean {
  return (
    facts?.incomplete === null &&
    facts.loadError === null &&
    facts.hookError === null &&
    !facts.timedOut &&
    facts.hits <= limits.hitLimit &&
    facts.tests.every(test => !test.failed && !test.timedOut)
  )
}

/**
 * Lists the test files of units, each once per project.
 *
 * @param ran - Units that ran.
 * @returns The files in the order of their first units.
 */
function listTargets(
  ran: readonly RanUnit[],
): { project: string; file: string }[] {
  let files = new Map(
    ran.map(({ planned: { unit } }) => {
      let { project, file } = unit
      return [getTestFileKey({ project, file }), { project, file }]
    }),
  )
  return [...files.values()]
}
