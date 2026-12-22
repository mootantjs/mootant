import type { SkipCategory } from '../mutant/skip-category'
import type { ListedJustifier } from './listed-justifier'
import type { ListedFocus } from './listed-focus'

/**
 * Candidate of a snippet that was considered and not emitted.
 */
export interface ListedSkip {
  /**
   * Mutant that justifies the skip, or null when no single mutant does.
   */
  by: ListedJustifier | null

  /**
   * Category of the skip: `equivalent`, `noise`, `timeout`, `owned`,
   * `subsumed`, `duplicate` or `invalid`.
   */
  category: SkipCategory

  /**
   * Part of the range that the candidate changes, which reports show in place
   * of the whole range; present when the mutator names one, on a removal that
   * drops one array element or object member with its comma, on the removal of
   * an argument, and on a change of a JSX attribute, tag or child that Mootant
   * places on the element around it. A removal that replaces the whole literal,
   * such as that of an accessor, has none.
   */
  focus?: ListedFocus

  /**
   * Text that would have been written in place of `original`.
   */
  replacement: string

  /**
   * Whether the skip rests on a guess, such as a method name, a syntactic type
   * hint or a name-based lower bound, rather than on a proof.
   */
  heuristic: boolean

  /**
   * Source text the candidate replaces.
   */
  original: string

  /**
   * Id of the mutator that considered the candidate.
   */
  mutator: string

  /**
   * Plain-English reason of the skip.
   */
  reason: string

  /**
   * 1-based UTF-16 column of the first replaced character.
   */
  column: number

  /**
   * 1-based line of the first replaced character.
   */
  line: number

  /**
   * Id of the skip rule: a built-in id such as `O3` or `lower-bound`, or
   * `namespace/name` for a rule of a plugin.
   */
  rule: string
}
