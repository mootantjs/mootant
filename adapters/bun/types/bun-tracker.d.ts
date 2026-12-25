import type { BunTestContext } from 'bun:test'

/**
 * Tracker of the tests of a unit (`createBunTracker`).
 */
export interface BunTracker {
  /**
   * Hook around each attempt of a test, with the test's own hooks in it.
   */
  around(run: () => Promise<void>, context: BunTestContext): Promise<void>

  /**
   * Ids of the sites evaluated outside tests, or null when coverage is not
   * collected.
   */
  covers: ReadonlySet<string> | null

  /**
   * Epoch milliseconds when the first test opened, in a dry run with a test.
   */
  opened: number | null

  /**
   * Whether two tests overlapped.
   */
  concurrent: boolean

  /**
   * Whether a test of `node:test` ran and none told of a failure, in a dry run.
   */
  nodeTest: boolean

  /**
   * Notes which open tests had failed when the mutant is reached.
   */
  reach(): void

  /**
   * Site evaluations outside tests, in a dry run.
   */
  hits: number
}
