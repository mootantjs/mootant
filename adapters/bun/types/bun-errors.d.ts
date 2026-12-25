/**
 * What the standard error of a test process tells of its failures
 * (`readBunErrors`).
 */
export interface BunErrors {
  /**
   * First line of the first error outside tests, or null when Bun printed none.
   */
  outside: string | null

  /**
   * First line that names an error or a crash, which tells best why the process
   * ended early, or null without one.
   */
  reason: string | null

  /**
   * Failures that Bun printed. It may list all of them once more at its end, so
   * up to twice as many as there are; fewer mean that some are missing.
   */
  count: number

  /**
   * How many of them it printed before the active mutant was reached; all of
   * them when it never was.
   */
  early: number
}
