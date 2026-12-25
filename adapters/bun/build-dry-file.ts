import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { DryFile } from '../../types/adapter/dry-file'
import type { DryTest } from '../../types/adapter/dry-test'
import type { BunOutcome } from './types/bun-outcome'
import type { BunRun, BunTry } from './types/bun-run'
import type { BunRecord } from './types/bun-record'

import { describeDryFailure } from './describe-dry-failure'
import { describeExit } from '../shared/describe-exit'
import { getTestId } from '../shared/get-test-id'
import { listOpenTests } from './list-open-tests'

/**
 * What the dry run of one test file reported.
 */
interface DryFileReport {
  /**
   * The hang of the process, or null when the watchdog did not stop it.
   */
  hung: DryRunResult['hung'][number] | null

  /**
   * Tests of the file, each with its one try, in the order they ended, those
   * that skipped themselves among them; none for a file that did not run to its
   * end.
   */
  tests: DryTest[]

  /**
   * The test file, without what it depended on.
   */
  entry: DryFile
}

/**
 * Builds the report of a test file of a dry run from what its process left
 * behind. What Bun says of a test in its report is its result; the records add
 * its coverage, its evaluations and its first message. The file failed to load
 * when it did not run to its end, when anything failed outside its tests, a
 * suite hook too, since that would come again in each unit and look like the
 * work of the mutant, and when its report has no case at all and it still ended
 * with a code that is not 0. Another code than 0 without a failure says
 * nothing: `-t` that matches no test of the file ends so, with those tests as
 * cases, and so does a test that sets `process.exitCode`. The load ends as the
 * first test opens, and what is left of the time beside it and the tests, as
 * the report has them, counts as hooks.
 *
 * @param outcome - What the process left behind, with its start record.
 * @param run - What it ran (`readBunRun`).
 * @param input - Test file, project root and budgets of the dry run.
 * @param input.timeouts - Budgets of the dry run.
 * @param input.root - Project root.
 * @param input.file - Absolute path of the test file.
 * @returns The test file, its tests and its hang.
 */
export function buildDryFile(
  outcome: BunOutcome,
  run: BunRun,
  input: { timeouts: DryRunRequest['timeouts']; root: string; file: string },
): DryFileReport {
  let { records, signal, exited, cases, code, hung } = outcome
  let { root, file } = input
  let start = records.find(record => record.kind === 'start')!
  let end = records.find(record => record.kind === 'end')
  let whole = !hung && end !== undefined && cases !== null
  let errors = run.failures
    .filter(failure => failure.kind !== 'test')
    .map(({ timedOut, message }) =>
      describeDryFailure({ message: message!, timedOut }, null),
    )
  if (errors.length === 0) {
    if (!whole) {
      errors.push(describeExit(outcome))
    } else if (code !== 0 && cases!.length === 0) {
      let how = signal ?? `exit code ${code}`
      errors.push(`The test process ended with ${how} and ran no test.`)
    }
  }
  let tests = whole ? run.tests.filter(({ kind }) => kind === 'test') : []
  let spent = tests.reduce((sum, test) => sum + test.duration, 0)
  let loadDuration =
    end === undefined ? 0 : (end.opened ?? end.ended) - start.time
  return {
    tests: tests.map(
      ({ outcome: result, occurrence, name, line, live, ...test }) => {
        let id = getTestId(root, file, { occurrence, name })
        let failed = result === 'failed'
        let { timedOut, message } = test
        let limit = timedOut ? readLimit(records, live) : 0
        return {
          tries: [
            {
              message:
                failed ?
                  describeDryFailure({ message: message!, timedOut }, limit)
                : null,
              skipped: result === 'skipped',
              covers: live?.covers ?? [],
              duration: test.duration,
              hits: live?.hits ?? 0,
              reached: false,
              mutant: null,
              strays: [],
              test: id,
              timedOut,
              failed,
            },
          ],
          project: '',
          line,
          name,
          file,
          id,
        }
      },
    ),
    entry: {
      hookDuration:
        end === undefined ? 0 : (
          Math.max(0, exited - start.time - loadDuration - spent)
        ),
      concurrent: end?.concurrent ?? false,
      loadFailed: errors.length > 0,
      covers: end?.covers ?? [],
      hits: end?.hits ?? 0,
      dependencies: null,
      loadDuration,
      project: '',
      errors,
      file,
    },
    hung: hung ? describeHang(records, input) : null,
  }
}

/**
 * Tells what ran as the watchdog stopped a process and how much time it had, as
 * the end of a sentence. Of several tests that ran it names the last one: Bun
 * runs a test up to its first `await` before the next one opens, so one that
 * never gives way is the last. The time depends on the longest of their limits
 * (`getDryDeadline`).
 *
 * @param records - Records of the process.
 * @param input - Test file, project root and budgets of the dry run.
 * @param input.timeouts - Budgets of the dry run.
 * @param input.root - Project root.
 * @param input.file - Absolute path of the test file.
 * @returns What the core stops the run with.
 */
function describeHang(
  records: readonly BunRecord[],
  input: { timeouts: DryRunRequest['timeouts']; root: string; file: string },
): DryRunResult['hung'][number] {
  let { timeouts, root, file } = input
  let open = listOpenTests(records)
  let last = open.at(-1)
  if (last === undefined) {
    return {
      budget: `${timeouts.file / 1000} s, not counting the limits of hooks`,
      name: null,
      test: null,
      file,
    }
  }
  let limit = last.timeout
  let longest = Math.max(...open.map(({ timeout }) => timeout))
  let budget = `${timeouts.test / 1000} s`
  if (longest > limit) {
    budget += ` plus the longest limit of the tests that ran with it, ${longest} ms, not counting the limits of hooks`
  } else if (limit > 0) {
    budget += ` plus the test's own limit of ${limit} ms, not counting the limits of its hooks; if it needs longer, raise that limit`
  } else {
    budget += ', not counting the limits of its hooks'
  }
  return { test: getTestId(root, file, last), name: last.name, budget, file }
}

/**
 * Reads the time limit of a test that ran out of time.
 *
 * @param records - What the process recorded.
 * @param live - What the test itself recorded, or null when that is not known.
 * @returns Milliseconds, or 0 when it is not known or was one of `node:test`,
 *   which names itself.
 */
function readLimit(records: readonly BunRecord[], live: BunTry | null): number {
  if (live === null || live.timedOut) {
    return 0
  }
  let limits = records.flatMap(record =>
    record.kind === 'open' && record.seq === live.seq ? [record.timeout] : [],
  )
  return limits[0]!
}
