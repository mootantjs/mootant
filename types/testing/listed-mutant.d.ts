import type { ListedFocus } from './listed-focus'

/**
 * Mutant of a snippet.
 */
export interface ListedMutant {
  /**
   * Part of the range that the mutant changes, which reports show in place of
   * the whole range, and at whose line ignore comments cover the mutant rather
   * than at `line`; present when the mutator names one, on a removal that drops
   * one array element or object member with its comma, on the removal of an
   * argument, and on a change of a JSX attribute, tag or child that Mootant
   * places on the element around it. A removal that replaces the whole literal,
   * such as that of an accessor, has none.
   */
  focus?: ListedFocus

  /**
   * Text written in place of `original`, in parentheses where its place needs
   * them, by the same rules for a plugin mutator as for a built-in one. `[]` in
   * place of `[a]` in an argument stays `[]`, and `{}` at the start of a
   * statement becomes `({})`.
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
   * The switched file of `mootant run` writes the replacement in parentheses,
   * which keep it apart from the tokens around it; here a space does that where
   * the two would run together: with `true` in place of `!flag`, `return!flag`
   * reads `return true`. In TypeScript a replacement without `<` or `>` may
   * still let the elements of a list around it read as type arguments, while
   * the switched file keeps them apart: with `t.x` in place of `original()`,
   * `f(a < b, original(), c > (d))` reads `f(a<b, t.x, c>(d))` here, and so
   * does the file with the replacement in parentheses. A plugin mutant that
   * writes the same text in place of the whole call gives the same snippet, so
   * the listing keeps only that one, though the switched file runs the two
   * differently.
   */
  code: string

  /**
   * Stable id of the mutant, as reports give it: 12 characters from the digits
   * and the lowercase letters without i, l, o and u. It hashes `filename` as
   * `mootant list` prints the path, the declarations around the mutant, the
   * mutator, both texts of `focus` when the mutant has one and of the whole
   * range otherwise, and the occurrence of the same change among them, and no
   * offset, so an edit elsewhere in the snippet keeps it, and so does an edit
   * inside the range outside the focus, such as in the children of the element
   * whose attribute the mutant removes.
   */
  id: string
}
