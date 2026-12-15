import type { ListedMutant } from './listed-mutant'

/**
 * Mutant of a snippet that an ignore comment excludes.
 */
export interface ListedIgnoredMutant extends ListedMutant {
  /**
   * Reason that the ignore comment gives after a colon or, without one, a text
   * that names the comment and its line, such as `Ignored by
   * mootant-ignore-next-line on line 3`.
   */
  reason: string
}
