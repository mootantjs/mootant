import type { BunOutcome } from './types/bun-outcome'
import type { BunCase } from './types/bun-case'
import type { BunRun } from './types/bun-run'

import { joinBunTests } from './join-bun-tests'

/**
 * Reads what a test process ran from its report and its records, and checks
 * that the two agree, as Bun promises neither the form of its report nor the
 * hooks that write the records: with other habits of a new Bun every mutant
 * could read as one that no test reaches.
 *
 * @param outcome - What the process left behind.
 * @param file - Absolute path of its test file.
 * @returns The tests, the failures and what does not agree.
 */
export function readBunRun(outcome: BunOutcome, file: string): BunRun {
  let { records, cases } = outcome
  let { tests, lost } = joinBunTests(listCases(outcome), records)
  let asked = records.some(
    record => record.kind === 'load' && record.file === file,
  )
  /**
   * After a preload that fails Bun leaves the test file out, but runs the hooks
   * that the preloads registered by then.
   */
  let unloaded =
    tests.some(test => test.kind === 'error') &&
    tests.every(
      test => test.kind === 'error' || (!asked && test.kind === 'hook'),
    )
  let odd: string | null = null
  if (cases !== null) {
    let bare = tests.find(
      test => test.outcome === 'passed' && test.live === null,
    )
    if (!asked && !unloaded) {
      odd = 'the hook that switches modules was not asked for the test file'
    } else if (bare !== undefined) {
      odd = `no record of the test "${bare.name}", which the report has`
    } else if (lost.length > 0) {
      odd = `no test "${lost[0]!.name}" in the report, which ran`
    }
  }
  return {
    failures: tests.filter(test => test.outcome === 'failed'),
    unloaded,
    tests,
    odd,
  }
}

/**
 * Lists the cases of the report with the one that Bun leaves out: an error
 * outside tests that holds more than one error of its bundler, as after a
 * mutant in the argument of a macro. Only the exit code and standard error tell
 * it.
 *
 * @param outcome - What the process left behind.
 * @param outcome.errors - What it printed about its failures.
 * @param outcome.cases - Cases of the report, or null without a whole one.
 * @param outcome.code - Exit code.
 * @returns The cases, none without a whole report.
 */
function listCases({
  errors,
  cases,
  code,
}: Pick<BunOutcome, 'errors' | 'cases' | 'code'>): BunCase[] {
  if (
    cases === null ||
    code === 0 ||
    errors.outside === null ||
    cases.some(entry => entry.outcome === 'failed')
  ) {
    return cases ?? []
  }
  return [
    ...cases,
    {
      title: '(unhandled error)',
      name: '(unhandled error)',
      message: errors.outside,
      outcome: 'failed',
      timedOut: false,
      duration: 0,
      line: null,
    },
  ]
}
