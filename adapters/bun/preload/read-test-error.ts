import { stripVTControlCharacters } from 'node:util'

import { getErrorMessage } from '../../shared/get-error-message'

/**
 * Code of the error with which a test of `node:test` fails.
 */
const NODE_TEST_CODE = 'ERR_TEST_FAILURE'

/**
 * Start of the message of `node:test` for a test that ran into its time limit.
 */
const LIMIT_MESSAGE = 'test timed out after '

/**
 * `stripVTControlCharacters` as this module loads.
 */
let stripColors = stripVTControlCharacters

/**
 * Fields of the error with which a test of `node:test` fails.
 */
interface TestFailure {
  /**
   * What failed, such as a subtest; missing for a time limit.
   */
  failureType?: string

  /**
   * What the test or its subtest threw.
   */
  cause?: unknown

  /**
   * Code of the error.
   */
  code?: unknown
}

/**
 * Reads what a test threw. A test of `node:test` fails with an error that wraps
 * the thrown one, or that of a subtest, which wraps one in turn, until one that
 * wraps nothing or was there before; only the words of the last such error tell
 * a time limit. The matchers of Bun color their messages where `FORCE_COLOR`
 * asks for it, which the report leaves out.
 *
 * @param error - What the test threw, or undefined when Bun tells nothing.
 * @returns First line of the message, or null without an error, and whether a
 *   time limit of `node:test` failed the test.
 */
export function readTestError(error: unknown): {
  message: string | null
  timedOut: boolean
} {
  if (error === undefined) {
    return { timedOut: false, message: null }
  }
  let thrown = error
  let failure = (thrown ?? {}) as TestFailure
  let seen = new Set<TestFailure>()
  while (failure.code === NODE_TEST_CODE && !seen.has(failure)) {
    seen.add(failure)
    let { cause } = failure
    if (cause === undefined) {
      break
    }
    thrown = cause
    failure = thrown ?? {}
  }
  let message = stripColors(getErrorMessage(thrown))
  let { failureType, code } = failure
  return {
    timedOut:
      code === NODE_TEST_CODE &&
      failureType === undefined &&
      message.startsWith(LIMIT_MESSAGE),
    message,
  }
}
