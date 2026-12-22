/**
 * Source lines a mutant touches, before and after it is applied: those of its
 * focus when the replacement is the original text with the replacement of the
 * focus written in place of the focus, such as an attribute that a change of a
 * JSX element removes, and those from `line` to `endLine` otherwise. A long
 * line keeps at most 80 code units of unchanged text before and after the
 * change.
 */
export interface ListReportDiff {
  /**
   * Code units of the first line shown left out at its start, the same on both
   * sides; 0 when it starts with the line.
   */
  cutStart: number

  /**
   * Lines shown, as read, without line breaks.
   */
  before: string[]

  /**
   * Lines shown, with the replacement written in place of `original`, or that
   * of the focus in place of the focus, without line breaks; the replacement
   * may add or remove lines.
   */
  after: string[]

  /**
   * Code units of the last line shown left out at its end, the same on both
   * sides; 0 when it ends with the line.
   */
  cutEnd: number
}
