/**
 * Mutant that justifies a skip.
 */
export interface ListedJustifier {
  /**
   * Id of the listed mutant when the skip was decided in its favor after ids
   * were assigned, as for duplicates and the solitary rule; null when a mutator
   * skipped the candidate or the justifying mutant is not listed itself.
   */
  id: string | null

  /**
   * Id of the mutator of the justifying mutant.
   */
  mutator: string

  /**
   * 1-based UTF-16 column where the justifying mutant is placed: at its focus
   * when it drops one array element or object member with its comma, and at the
   * start of the range it replaces otherwise.
   */
  column: number

  /**
   * 1-based line where the justifying mutant is placed, as for `column`.
   */
  line: number
}
