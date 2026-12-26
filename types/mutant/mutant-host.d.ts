import type { SourceRange } from '../source/source-range'
import type { TextEdit } from '../source/text-edit'

/**
 * How the mutant switch hosts a mutant, with what the host needs: a mutant that
 * replaces a range is hosted around that range, or around more of the code
 * where its replacement needs it, and the removal of an array element or an
 * object member is hosted with the other removals of its literal.
 */
export type MutantHost = RemovalHost | RangeHost

/**
 * Mutant hosted around the range it replaces, or around a wider one.
 */
interface RangeHost {
  /**
   * `expression` for a conditional expression around the replaced expression,
   * `block` for an `if`/`else` around the replaced statement.
   */
  kind: 'expression' | 'block'

  /**
   * Range around the replaced one that every branch of the switch writes whole,
   * such as the call whose callee the mutant turns into a member (see
   * `findReferenceHost`). Absent when the mutant is hosted around the replaced
   * range. Reports leave it out.
   */
  host?: SourceRange

  /**
   * Edit inside the replaced range that the mutant amounts to, which reports
   * show in place of the whole range: the one the mutator names, or, for the
   * removal of an argument, the argument with an empty text. A change of a JSX
   * attribute, tag or child that Mootant places on the element or fragment
   * around it always has one: the one the mutator names, else the replaced node
   * with the text written in its place, and for a JSX text that is not white
   * space alone the text without the runs of white space with a line break at
   * its ends (see `placeJsxReplacement`). Absent otherwise. The mutant is
   * placed at its start (see `getMutantSite`).
   */
  focus?: TextEdit
}

/**
 * Removal of an array element (`element`) or an object member (`property`),
 * hosted at its literal: the switched file runs the literal as written unless
 * one of its removals is active, and then a copy without that element.
 */
interface RemovalHost {
  /**
   * `element` in an array literal, `property` in an object literal.
   */
  kind: 'property' | 'element'

  /**
   * Range of the literal the element or member is removed from.
   */
  list: SourceRange

  /**
   * The removed element or member, with an empty text; reports show it in place
   * of the whole range.
   */
  focus: TextEdit
}
