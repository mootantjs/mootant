/**
 * Part of the end record of a test process that shared code reads: what the
 * code read and loaded. Each adapter's end record adds facts of its own.
 */
export interface UnitEndRecord {
  /**
   * Names of the environment variables the code read, `*` when it listed them
   * all and `LISTED_NAMES` when it listed their names alone, sorted.
   */
  environment: string[]

  /**
   * Files and directories among `files` that the code changed itself, sorted.
   */
  modified: string[]

  /**
   * Absolute paths in Node's `require` cache at the exit.
   */
  required: string[]

  /**
   * Files and directories the code read that count as inputs
   * (`createInputFilter`), a missing one included, sorted.
   */
  files: string[]

  /**
   * Whether the code changed files or directories that would count as inputs,
   * tried to, or opened one in a way that lets it change it later, but for
   * those in a directory that `mkdtemp` made, or loaded `node:sqlite`, whose
   * databases go past `node:fs`. The next run of the test file finds what is
   * left of them, so its units run every test, as one after a failure may put
   * back what the code before it changed.
   */
  writes: boolean

  /**
   * Tag of the record a test process writes as it exits.
   */
  kind: 'end'
}
