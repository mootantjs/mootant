import type { Node } from 'oxc-parser'

import type { SkipNote } from '../mutant/skip-note'
import type { TextEdit } from '../source/text-edit'

/**
 * Proposal of a mutator: replace one node of the file with new text.
 */
export interface Replacement {
  /**
   * Whether this mutant counts for the solitary rule, in place of
   * `countsForSolitary` in the meta of its mutator, which decides when this is
   * omitted, so one mutator can count some of its mutants and not others. The
   * rule guesses that a test which kills a counted mutant also kills the coarse
   * mutant that removes the code around it. Count a mutant when the tests
   * likely to kill it check a result that only that code produces, not when a
   * test that checks only that something did not happen, is gone or is back to
   * its first value may kill it, since such a test also passes without the
   * code. Of the mutants of `useEffect(sync, [a, b])`, neither counts, with or
   * without a cleanup: a test that checks that a rerender does not repeat the
   * effect kills `useEffect(sync)`, a test that checks that a value `sync`
   * wrote is back to its first value after a change kills `[a, b]` → `[]`, and
   * both tests pass with the whole call removed. On a replacement that is not
   * skipped, a value other than true or false is a mutator error, and the
   * replacement is dropped.
   */
  countsForSolitary?: boolean

  /**
   * Nodes whose effect a coarse mutant removes as a whole, such as a removed
   * statement, or a returned local with its initializer and writes. The mutant
   * is dropped when another counted mutant of the file lies inside one of them
   * (the solitary rule; see `countsForSolitary`).
   */
  solitary?: readonly Node[]

  /**
   * Edit inside the replaced node that the mutant amounts to, such as the
   * changed part of a regular expression pattern. Reports show it in place of
   * the whole node; the mutant still replaces the whole node. The mutant is
   * placed at its start: ignore directives cover the mutant there, and
   * `isActive` answers for the mutant when it is given the focus. Mootant sets
   * the focus of a removal (see `text`), whatever the mutator gives: the
   * removed element, member or argument with an empty text, or none when the
   * removal replaces a whole literal.
   */
  focus?: TextEdit

  /**
   * Why the mutator does not emit the replacement. A skipped replacement never
   * becomes a mutant and never counts for the solitary rule, deduplication or
   * ids; `mootant list --skipped` shows it with the reason.
   */
  skip?: SkipNote

  /**
   * Text written in place of the node, built from slices of the original
   * source. An expression must parse inside parentheses, a statement list
   * inside braces, where the node stands; a text of a plugin mutator that does
   * not is a mutator error, and its replacement is dropped. An empty text
   * removes an element of an array literal, a member of an object literal or an
   * argument of a call or `new` with the comma next to it: Mootant writes the
   * list without it, so `{ node: call.arguments[1], text: '' }` turns
   * `useEffect(sync, [id])` into `useEffect(sync)`. An empty text for any other
   * expression is a mutator error.
   */
  text: string

  /**
   * Node whose whole range, from `node.start` to `node.end`, is replaced: an
   * expression in a value position or a statement of the runtime tree. A quoted
   * JSX attribute value is replaced too when it and the text are string
   * literals without a backslash, a control character or a character reference,
   * and a compiler such as Solid's reads the attribute the same way in braces,
   * where Mootant hosts it: not for `value`, a boolean attribute, a name that
   * starts with `on`, `ref`, `children`, `class`, `className`, `classList`,
   * `style`, `innerHTML`, `innerText`, `textContent`, or an attribute of a
   * custom element or of Solid's namespaces, such as `bool:`. With an empty
   * text, the node is an element, a member or an argument as its list holds it,
   * parentheses included, and the mutant replaces the element with its comma,
   * or the whole literal, or the call, or the optional chain around a call that
   * an optional link can skip, as in `a?.b(c)`, written without it.
   */
  node: Node
}
