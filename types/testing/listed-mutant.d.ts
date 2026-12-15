import type { ListedFocus } from './listed-focus'

/**
 * Mutant of a snippet.
 */
export interface ListedMutant {
  /**
   * Part of the range that the mutant changes, which reports show in place of
   * the whole range; present when the mutator names one, and on a removal that
   * drops one array element or object member with its comma. A removal that
   * replaces the whole literal, such as that of an accessor, has none.
   */
  focus?: ListedFocus

  /**
   * Text written in place of `original`: the text the mutator returned, in
   * parentheses where its place needs them. The text of a plugin mutator gets
   * them in any place that does not take every expression, unless it is one
   * token or in parentheses already.
   */
  replacement: string

  /**
   * Source text the mutant replaces.
   */
  original: string

  /**
   * Id of the mutator: `name` or `namespace/name`.
   */
  mutator: string

  /**
   * 1-based UTF-16 column of the first replaced character.
   */
  column: number

  /**
   * 1-based line of the first replaced character.
   */
  line: number

  /**
   * Whole snippet with `replacement` in place of `original`: the file that
   * deduplication compares, so no two mutants of a listing have the same one.
   * The switched file of `mootant run` writes the replacement in parentheses
   * and apart from the tokens around it, while here a replacement can run into
   * them: with `flag` in place of `!flag`, `return!flag` turns into one word.
   */
  code: string

  /**
   * Stable id of the mutant, as reports give it: 12 characters from the digits
   * and the lowercase letters without i, l, o and u. It hashes `filename` as
   * `mootant list` prints the path, the declarations around the mutant, the
   * mutator, both texts and the occurrence of the same change among them, and
   * no offset, so an edit elsewhere in the snippet keeps it.
   */
  id: string
}
