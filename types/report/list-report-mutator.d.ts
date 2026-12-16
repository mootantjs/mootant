/**
 * Mutator that took part in a list run.
 */
export interface ListReportMutator {
  /**
   * One sentence describing the fault it models.
   */
  description: string

  /**
   * Address of the page that documents it, from its meta, or null when it has
   * none.
   */
  url: string | null

  /**
   * Number of its mutants, pending and ignored.
   */
  mutants: number

  /**
   * Id: `name` or `plugin/name`.
   */
  id: string
}
