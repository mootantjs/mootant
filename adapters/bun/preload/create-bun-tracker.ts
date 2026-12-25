import type { BunTestContext, BunTask } from 'bun:test'

import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { InputTracking } from '../../shared/types/input-tracking'
import type { BunTracker } from '../types/bun-tracker'
import type { BunWriter } from '../types/bun-writer'
import type { BunUnit } from '../types/bun-unit'

import { readTestError } from './read-test-error'

/**
 * How the report of Bun calls a test without a title.
 */
const UNTITLED = '(unnamed)'

/**
 * What stands between the names of suites and tests.
 */
const SEPARATOR = ' > '

/**
 * Limit from which on Bun has no timer for a test, the longest delay of one.
 * `Infinity` arrives as a larger number.
 */
const LONGEST_LIMIT = 2 ** 31 - 1

/**
 * `Object.getPrototypeOf` as this module loads.
 */
let { getPrototypeOf } = Object

/**
 * `process.getBuiltinModule` as this module loads.
 */
let { getBuiltinModule } = process

/**
 * `Reflect.get` as this module loads.
 */
let { get } = Reflect

/**
 * A test that opened.
 */
interface OpenTest {
  /**
   * Ids of the sites evaluated in its attempts, or null when coverage is not
   * collected.
   */
  covers: Set<string> | null

  /**
   * Whether its attempt had failed when the mutant was reached.
   */
  failedBefore: boolean

  /**
   * Whether it ran beside another test of its name.
   */
  overlapped: boolean

  /**
   * Earlier tests of the process with the same name.
   */
  occurrence: number

  /**
   * Whether `node:test` told of a failure in its attempt.
   */
  broken: boolean

  /**
   * Errors of its attempts before the one that runs.
   */
  errors: number

  /**
   * Site evaluations of the process when its attempt began.
   */
  before: number

  /**
   * What Bun tells of it.
   */
  task: BunTask

  /**
   * Full name of the test.
   */
  name: string

  /**
   * Site evaluations in its attempts that ended.
   */
  hits: number

  /**
   * Position in the order in which the tests opened.
   */
  seq: number
}

/**
 * Creates the tracker of the tests of a unit, whose hook around each attempt of
 * a test writes a record as the attempt ends, and in a dry run one as it
 * begins. A test is known by its full name and by how many tests of that name
 * opened before it, which is the same in every run of a file. In a dry run a
 * site evaluated while tests are open counts for each of them, since nothing
 * tells apart which of the overlapping ones asked for it, and else for the
 * file.
 *
 * A failure counts as one after the reach when the attempt had not failed yet
 * as the mutant was reached. `node:test` keeps the failure of a subtest to
 * itself until all of them ended, and that of a test until its hooks ran, so
 * the tracker listens to the channel where it tells of them at once.
 *
 * In an isolated unit with bail, once a test failed so with no attempt left,
 * the tests that open later are skipped, with the teardown of the file still to
 * run, which Bun's own `--bail` leaves out; unless the code changed files by
 * then, which a later test may put back. Bun may turn a failure around
 * afterwards, as for `test.failing`; the record of the bail names the test, so
 * that the main process can tell.
 *
 * @param runtime - Mutant runtime of the process, whose coverage the tracker
 *   sets in a dry run.
 * @param unit - What the process runs.
 * @param report - What the tracker asks and where it reports.
 * @param report.writes - Tells whether the code changed files so far
 *   (`InputTracking.writes`).
 * @param report.write - Writer of records.
 * @param report.now - Time as the records have it.
 * @returns The hook, and what the end record tells of the tests.
 */
export function createBunTracker(
  runtime: MutantRuntime,
  unit: Pick<BunUnit, 'nodeTest' | 'mode' | 'bail'>,
  report: Pick<BunWriter, 'write' | 'now'> & Pick<InputTracking, 'writes'>,
): BunTracker {
  let { writes, write, now } = report
  let dry = unit.mode === 'dry'
  let occurrences = new Map<string, number>()
  let tries = new Map<string, OpenTest>()
  let running = new Set<OpenTest>()
  let outside = new Set<string>()
  let bailed = false
  let subscribe =
    unit.nodeTest ?
      getBuiltinModule('node:diagnostics_channel').subscribe
    : null

  /**
   * Starts listening to `node:test`, when the unit asks for it. Not before the
   * first test opens, as it registers a hook of its own for whoever listens
   * earlier.
   */
  function listen(): void {
    let told = false
    if (dry) {
      subscribe?.('tracing:node.test:start', () => {
        tracker.nodeTest = !told
      })
    }
    subscribe?.('tracing:node.test:error', () => {
      told = true
      tracker.nodeTest = false
      for (let entry of running) {
        entry.broken = true
      }
    })
  }

  /**
   * Notes a test that opens.
   *
   * @param task - What Bun tells of it.
   * @returns The test.
   */
  function open(task: BunTask): OpenTest {
    let name = getName(task)
    let occurrence = occurrences.get(name) ?? 0
    occurrences.set(name, occurrence + 1)
    let entry: OpenTest = {
      covers: dry ? new Set() : null,
      failedBefore: false,
      overlapped: false,
      seq: tries.size,
      broken: false,
      occurrence,
      errors: 0,
      before: 0,
      hits: 0,
      name,
      task,
    }
    tries.set(task.id, entry)
    return entry
  }

  /**
   * Begins an attempt of a test. It forgets how the attempt before failed,
   * unless that was by a subtest of `node:test`, which runs none again, so that
   * the test fails for the same one in every later attempt.
   *
   * @param entry - The test.
   */
  function begin(entry: OpenTest): void {
    let { occurrence, name, task, seq } = entry
    let { errors = [] } = task.result ?? {}
    let { failureType } = (errors.at(-1) ?? {}) as { failureType?: string }
    let stays = failureType === 'subtestsFailed'
    entry.failedBefore &&= stays
    entry.broken &&= stays
    entry.errors = errors.length
    entry.before = runtime.hits
    for (let other of running) {
      if (other.name === name) {
        other.overlapped = true
        entry.overlapped = true
      }
    }
    running.add(entry)
    tracker.concurrent ||= running.size > 1
    if (dry) {
      let { timeout = 0 } = task
      write({
        timeout: timeout < LONGEST_LIMIT ? timeout : 0,
        kind: 'open',
        occurrence,
        name,
        seq,
      })
      tracker.opened ??= now()
    }
  }

  /**
   * Ends an attempt of a test.
   *
   * @param entry - The test.
   */
  function end(entry: OpenTest): void {
    running.delete(entry)
    let { occurrence, covers, name, task, seq } = entry
    let { retryCount = 0, errors, state } = task.result ?? {}
    let failed = state === 'fail'
    let reached = runtime.reached && (!failed || !entry.failedBefore)
    entry.hits += runtime.hits - entry.before
    write({
      ...readTestError(failed ? errors?.[entry.errors] : undefined),
      covers: covers === null ? null : [...covers].toSorted(),
      overlapped: entry.overlapped,
      skipped: state === 'skip',
      hits: entry.hits,
      kind: 'try',
      occurrence,
      reached,
      failed,
      name,
      seq,
    })
    if (
      failed &&
      reached &&
      !bailed &&
      unit.bail &&
      retryCount >= (task.retry ?? 0) &&
      !writes()
    ) {
      bailed = true
      write({ kind: 'bail', seq })
    }
  }

  let tracker: BunTracker = {
    async around(...given) {
      /**
       * A second parameter of its own would make Bun set fixtures of the test
       * up for the hook.
       */
      let [run, context] = given
      let task = getOwn(context, 'task')
      let entry = tries.get(task.id)
      if (entry === undefined) {
        if (tries.size === 0) {
          listen()
        }
        entry = open(task)
        if (bailed && !writes()) {
          getOwn(context, 'skip')('mootant')
        }
      }
      begin(entry)
      try {
        await run()
      } finally {
        end(entry)
      }
    },
    reach: () => {
      for (let entry of running) {
        entry.failedBefore = entry.broken || entry.task.result?.state === 'fail'
      }
    },
    covers: dry ? outside : null,
    concurrent: false,
    nodeTest: false,
    opened: null,
    hits: 0,
  }
  if (dry) {
    runtime.coverage = {
      add: id => {
        if (running.size === 0) {
          tracker.hits += 1
          outside.add(id)
        }
        for (let { covers } of running) {
          covers!.add(id)
        }
      },
    }
  }
  return tracker
}

/**
 * Names a test as the report of Bun does.
 *
 * @param task - What Bun tells of the test.
 * @returns Its full name.
 */
function getName({ fullTestName, fullName, name }: BunTask): string {
  if (name !== '' || fullName.endsWith(SEPARATOR)) {
    return fullTestName
  }
  return fullTestName === '' ? UNTITLED : (
      `${fullTestName}${SEPARATOR}${UNTITLED}`
    )
}

/**
 * Reads what Bun put in the context of a test, also where a fixture of the
 * project has the same name and hides it.
 *
 * @param context - Context of the test.
 * @param key - What to read.
 * @returns The value of Bun.
 */
function getOwn<Key extends keyof BunTestContext>(
  context: BunTestContext,
  key: Key,
): BunTestContext[Key] {
  return get(getPrototypeOf(context) as BunTestContext, key, context)
}
