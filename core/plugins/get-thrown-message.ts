/**
 * Reads the message of a value that the code of a plugin threw. The value may
 * be anything, and converting it to text may throw as well, so only a text that
 * it already has is taken.
 *
 * @param thrown - Thrown value, an error as a rule.
 * @returns The message, or a text that says there is none.
 */
export function getThrownMessage(thrown: unknown): string {
  let message: unknown
  try {
    message = typeof thrown === 'string' ? thrown : (thrown as Error).message
  } catch {}
  return typeof message === 'string' && message !== '' ?
      message
    : 'it threw a value without a message.'
}
