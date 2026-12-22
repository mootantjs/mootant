/**
 * Part of a mutant's range that the mutant changes, such as the edited part of
 * a regular expression pattern, a removed array element without its comma, or a
 * JSX attribute, tag or child whose change Mootant places on the element around
 * it. Apply the mutant with `original` and `replacement` of the mutant; the
 * focus only says where to look. Reports show the lines of the focus when the
 * replacement amounts to it (see `ListReportDiff`), and the id and `--since` go
 * by the focus rather than by the whole range.
 */
export interface ListReportFocus {
  /**
   * Text written in place of `original`.
   */
  replacement: string

  /**
   * Source text of the changed part; empty for an insertion.
   */
  original: string

  /**
   * 1-based UTF-16 column of the first changed character.
   */
  column: number

  /**
   * UTF-16 offset of the first changed code unit in the file as read.
   */
  start: number

  /**
   * 1-based line of the first changed character.
   */
  line: number

  /**
   * UTF-16 offset just past the last changed code unit.
   */
  end: number
}
