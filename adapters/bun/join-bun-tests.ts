import type { BunTest, BunTry } from './types/bun-run'
import type { BunRecord } from './types/bun-record'
import type { BunCase } from './types/bun-case'

import { cleanTestName } from './clean-test-name'

/**
 * Titles that Bun gives a failure that belongs to no test, with what failed.
 */
const FAILURES = new Map<string, 'error' | 'hook'>([
  ['(unhandled error)', 'error'],
  ['(unnamed)', 'hook'],
])

/**
 * What a process left behind of the tests of one name.
 */
interface NamedTests {
  /**
   * Cases of the report, in its order.
   */
  cases: BunCase[]

  /**
   * Records without a case so far, in the order the tests ended.
   */
  tries: BunTry[]
}

/**
 * Joins the cases of a report with the records of the same tests, name by name
 * (`pairTests`). Earlier attempts of a retried test do not count, and a test
 * that Bun skipped without running it is left out. The message of a failed test
 * is that of its record, when it has one, since the report names only the outer
 * test of `node:test`; for a time limit of Bun the record has none, and that of
 * the report stands.
 *
 * @param cases - Cases of the report.
 * @param records - Records of the process.
 * @returns The tests and failures in the order of the report, and the records
 *   that no case fits.
 */
export function joinBunTests(
  cases: readonly BunCase[],
  records: readonly BunRecord[],
): { tests: BunTest[]; lost: BunTry[] } {
  let last = new Map<number, BunTry>()
  for (let record of records) {
    if (record.kind === 'try') {
      last.delete(record.seq)
      last.set(record.seq, record)
    }
  }
  let named = new Map<string, NamedTests>()

  /**
   * Gives what there is of the tests of a name.
   *
   * @param name - Full name, as the report or a record has it.
   * @returns The cases and records so far.
   */
  function getNamed(name: string): NamedTests {
    let key = cleanTestName(name)
    let tests = named.get(key) ?? { cases: [], tries: [] }
    named.set(key, tests)
    return tests
  }

  for (let record of last.values()) {
    getNamed(record.name).tries.push(record)
  }
  for (let entry of cases) {
    getNamed(entry.name).cases.push(entry)
  }
  let found = new Map<BunCase, BunTry>()
  for (let tests of named.values()) {
    pairTests(tests, found)
  }
  return {
    tests: cases.flatMap(entry => {
      let live = found.get(entry) ?? null
      if (live === null && entry.outcome === 'skipped') {
        return []
      }
      let failed = entry.outcome === 'failed'
      let failure = failed ? FAILURES.get(entry.title) : null
      let threw = failed && live?.failed === true ? live : null
      return {
        ...entry,
        timedOut: entry.timedOut || threw?.timedOut === true,
        kind: live === null ? (failure ?? 'test') : 'test',
        message: threw?.message ?? entry.message,
        occurrence: live?.occurrence ?? 0,
        name: live?.name ?? entry.name,
        live,
      }
    }),
    lost: [...named.values()].flatMap(({ tries }) => tries),
  }
}

/**
 * Finds the record of each case of a name, and takes it out of the list. The
 * report and the records both have the tests in the order they ended, so when
 * none of the name overlapped and there is a record for every one that ran, the
 * n-th record belongs to the n-th case. Its state says nothing against that, as
 * Bun may turn a result around afterwards: that of `test.failing`, or for a
 * missing assertion.
 *
 * Otherwise a case takes the first record that ended as it says: tests that
 * overlap can swap places, and a failure without a record stands among the
 * cases, such as that of a fixture that Bun sets up before the hooks, or of a
 * suite hook, which has the title of a test without one. A test that passed
 * always has a record, so it takes another one when none agrees, and a failure
 * takes one only while there are more than the tests that passed need. What is
 * left goes to the failures in their order.
 *
 * A skipped case has a record when the test skipped itself, or when it is a
 * todo test that ran.
 *
 * @param named - Cases and records of the name.
 * @param found - Records by case, to which it adds.
 */
function pairTests(
  { cases, tries }: NamedTests,
  found: Map<BunCase, BunTry>,
): void {
  /**
   * Gives a case without a record the first one that fits.
   *
   * @param entry - The case.
   * @param fits - Tells whether a record fits.
   * @returns Whether it got one.
   */
  function take(entry: BunCase, fits: (record: BunTry) => boolean): boolean {
    let index = found.has(entry) ? -1 : tries.findIndex(fits)
    if (index === -1) {
      return false
    }
    found.set(entry, tries.splice(index, 1)[0]!)
    return true
  }

  let ended = tries.filter(({ skipped }) => !skipped)
  let ran = cases.filter(({ outcome }) => outcome !== 'skipped')
  let ordered =
    ran.length === ended.length && ended.every(({ overlapped }) => !overlapped)
  let spare =
    ended.length - ran.filter(({ outcome }) => outcome === 'passed').length
  for (let entry of ran) {
    let failure = entry.outcome === 'failed'
    if (failure && spare <= 0) {
      continue
    }
    let agreed = take(
      entry,
      ({ skipped, failed }) => !skipped && (ordered || failed === failure),
    )
    if (!failure) {
      take(entry, ({ skipped }) => !skipped)
    } else if (agreed) {
      spare -= 1
    }
  }
  for (let entry of ran) {
    take(entry, ({ skipped }) => !skipped)
  }
  for (let entry of cases) {
    if (entry.outcome === 'skipped' && !take(entry, record => record.skipped)) {
      take(entry, () => true)
    }
  }
}
