/**
 * Words of the message with which Bun refuses `.only` in a CI.
 */
const REFUSED_ONLY = 'is disabled in CI environments to prevent accidentally'

/**
 * Completes the message of a failure of a dry run where Bun's own advice does
 * not fit a run of mootant: Bun runs as in a CI, whatever the environment says,
 * and a time limit is the project's to raise. The report of Bun does not tell
 * whether the test or a hook around it ran out of its limit.
 *
 * @param failure - What Bun tells of it.
 * @param failure.message - First line of what Bun says.
 * @param failure.timedOut - Whether a time limit failed the test.
 * @param limit - Milliseconds of the test's limit, 0 without a known one, or
 *   null for a failure outside tests.
 * @returns The message, with a sentence of its own in these cases.
 */
export function describeDryFailure(
  failure: { timedOut: boolean; message: string },
  limit: number | null,
): string {
  let { timedOut, message } = failure
  if (message.includes(REFUSED_ONLY)) {
    return `${message} mootant runs Bun as in CI; remove .only.`
  }
  if (!timedOut || limit === 0) {
    return message
  }
  return limit === null ?
      'A suite hook ran out of its time limit; raise that limit, or --timeout in the test script.'
    : `${message}. The test has a limit of ${limit} ms and each of its hooks one of its own; raise the one that ran out, or --timeout in the test script.`
}
