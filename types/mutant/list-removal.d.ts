import type {
  ObjectExpression,
  ArrayExpression,
  CallExpression,
  NewExpression,
  Node,
} from 'oxc-parser'

import type { MutantKind } from './mutant-kind'

/**
 * Removal of one element of a comma-separated list, which a mutator asks for
 * with an empty replacement text: an element of an array literal, a member of
 * an object literal or an argument of a call or `new`.
 */
export type ListRemoval = ArgumentRemoval | LiteralRemoval

/**
 * Removal of one element of an array literal or one member of an object
 * literal.
 */
interface LiteralRemoval {
  /**
   * Kind of the narrowed removal: `element` in an array, `property` in an
   * object.
   */
  kind: Extract<MutantKind, 'property' | 'element'>

  /**
   * Node that the removal replaces when it is not narrowed: the literal.
   */
  target: ObjectExpression | ArrayExpression

  /**
   * Literal the element or member is removed from.
   */
  list: ObjectExpression | ArrayExpression

  /**
   * Whether the removal is narrowed to the element and hosted with the other
   * removals of its literal; false when it replaces the whole literal: for
   * every element of an array with a hole, for a member that a spread would
   * change, such as an accessor, and for every removal in a Svelte template. In
   * TypeScript a narrowed removal also replaces the elements before it that it
   * puts in parentheses (see `groupJoinedElements`).
   */
  narrow: boolean

  /**
   * Number of elements or members of the literal whose removal is not narrowed,
   * each of which takes a copy of the whole literal.
   */
  copies: number

  /**
   * Position of the element or member in the literal.
   */
  index: number
}

/**
 * Removal of one argument of a call or `new`, a spread included. It is never
 * narrowed and takes no copy: its mutant replaces the call, or the optional
 * chain around it, with the text of that node without the argument.
 */
interface ArgumentRemoval {
  /**
   * Call or `new` the argument is removed from.
   */
  list: CallExpression | NewExpression

  /**
   * Marks the removal of an argument.
   */
  kind: 'argument'

  /**
   * Position of the argument in the call.
   */
  index: number

  /**
   * Node the removal replaces: the call, or the root of its optional chain when
   * an optional link at or below the call can skip it, as in `a?.b(c)`, where
   * the mutant switch cannot wrap the call alone.
   */
  target: Node
}
