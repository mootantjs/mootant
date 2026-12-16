/**
 * Part of the range of a mutant that the mutant changes, such as the edited
 * part of a regular expression pattern, or a removed array element or argument
 * without its comma.
 */
export interface ListedFocus {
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
   * 1-based line of the first changed character.
   */
  line: number
}
