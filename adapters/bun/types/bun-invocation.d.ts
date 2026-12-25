/**
 * What one test process of Bun is started with (`createBunInvocation`).
 */
export interface BunInvocation {
  /**
   * Absolute path of the JUnit report that Bun writes as the process ends.
   */
  report: string

  /**
   * Arguments between the binary and the test file.
   */
  args: string[]
}
