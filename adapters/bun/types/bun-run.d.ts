import type { BunRecord } from './bun-record'
import type { BunCase } from './bun-case'

/**
 * What a test process ran, read from its report and its records together
 * (`readBunRun`).
 */
export interface BunRun {
  /**
   * Cases that failed, in the order Bun printed them.
   */
  failures: BunTest[]

  /**
   * How the report and the records contradict each other, as the end of a
   * sentence; neither can be trusted then. Null when they agree, and without a
   * whole report.
   */
  odd: string | null

  /**
   * Whether errors outside tests are all there is, as when the test file or a
   * preload did not load; hooks of the preloads may have failed beside them
   * when Bun never asked for the test file.
   */
  unloaded: boolean

  /**
   * Tests that ran and everything else that failed, in the order they ended;
   * tests that Bun skipped without running them are left out.
   */
  tests: BunTest[]
}

/**
 * Case of the report with the record of the same test (`joinBunTests`), which
 * tells its message and a time limit of `node:test` too.
 */
export interface BunTest extends BunCase {
  /**
   * What failed: a test, a suite hook, or something outside tests. A case that
   * did not fail is always a test.
   */
  kind: 'error' | 'hook' | 'test'

  /**
   * Record of its last attempt, or null for one that is no test, and for a test
   * that failed before its hooks ran.
   */
  live: BunTry | null

  /**
   * Earlier tests of the process with the same name, counted as they open.
   */
  occurrence: number
}

/**
 * Record of an attempt of a test that ended.
 */
export type BunTry = Extract<BunRecord, { kind: 'try' }>
