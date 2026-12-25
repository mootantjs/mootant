/**
 * Test case of the report that Bun writes at the end of a run
 * (`readJunitReport`).
 */
export interface BunCase {
  /**
   * What became of the test in Bun's own words, so a `test.failing` that threw
   * passed; a todo test counts as skipped.
   */
  outcome: 'skipped' | 'failed' | 'passed'

  /**
   * First line of the failure, at most 200 code units, or null without one.
   */
  message: string | null

  /**
   * 1-based line of the test in its file, or null when Bun does not tell.
   */
  line: number | null

  /**
   * Whether a time limit of Bun failed it, its own or that of a hook.
   */
  timedOut: boolean

  /**
   * Milliseconds of its last attempt or repeat, its hooks included.
   */
  duration: number

  /**
   * Name without the suites; `(unnamed)` for a suite hook that failed and
   * `(unhandled error)` for an error outside tests, but a test can have such a
   * name too.
   */
  title: string

  /**
   * Full name with suites, joined by `>`, without the suites that have no
   * title.
   */
  name: string
}
