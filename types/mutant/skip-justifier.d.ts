/**
 * Mutant that justifies a skip.
 */
export interface SkipJustifier {
  /**
   * Id of the listed mutant when the skip was decided after ids were assigned,
   * as for duplicates and the solitary rule, and that mutant is listed; null
   * otherwise.
   */
  id: string | null

  /**
   * Id of the mutator of the justifying mutant.
   */
  mutator: string

  /**
   * Offset where the justifying mutant is placed: the start of its focus when
   * it has one, and of the range it replaces otherwise (see `getMutantSite`). A
   * skip that a mutator returns names it at the start of the node in its `by`,
   * which may also be the start of the range a mutant with a focus replaces.
   */
  start: number
}
