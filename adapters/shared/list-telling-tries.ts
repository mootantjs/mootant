import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { TryFacts } from '../../types/adapter/try-facts'

/**
 * Lists the tries of an isolated unit that can change its verdict. The facts of
 * every unit stay in memory until the last unit of the run ended, so with all
 * tries a test file of a thousand tests would add a thousand for each mutant.
 *
 * The first try that failed or ran out of time from the reach on decides the
 * unit, so those after it say nothing, but for the one with the most hits: a
 * unit past its hit limit is a timeout of that one. Before it only the first
 * that reached the mutant counts, and those that failed, ran out of time or had
 * stray errors. A unit that something stopped without such a try keeps them
 * all: the core then looks for the tests that reach the mutant and did not
 * run.
 *
 * @param facts - Facts of the unit, with every try.
 * @returns The tries, in the order given.
 */
export function listTellingTries(facts: IsolatedFacts): TryFacts[] {
  let { hookError, strays, tests } = facts
  let failed = tests.filter(test => test.failed || test.timedOut)
  let reached = tests.findIndex(test => test.reached)
  let last = tests.length
  if (hookError !== null || failed.length > 0 || strays.length > 0) {
    last = tests.findIndex(
      (test, index) =>
        reached !== -1 && index >= reached && (test.failed || test.timedOut),
    )
    if (last === -1) {
      return tests
    }
  }
  let [busiest] = failed.toSorted((left, right) => right.hits - left.hits)
  return tests.filter(
    (test, index) =>
      index === reached ||
      test === busiest ||
      (index <= last &&
        (test.failed || test.timedOut || test.strays.length > 0)),
  )
}
