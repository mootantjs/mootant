/**
 * What the text of a module tells of inputs that nothing sees as the tests run
 * (`checkSourceText`).
 */
export interface SourceMarks {
  /**
   * Whether the module may read variables of an object it has, other than
   * `process.env`, which is tracked.
   */
  variables: boolean

  /**
   * Whether Bun reads files for it that nobody can name.
   */
  files: boolean

  /**
   * Whether it names the object `Bun`, through which nothing sees a variable
   * read.
   */
  bun: boolean
}
