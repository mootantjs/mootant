import type { ObjectExpression, ArrayExpression, Node } from 'oxc-parser'

import type { ListRemoval } from '../../types/mutant/list-removal'
import type { Replacement } from '../../types/mutator/replacement'
import type { TreeIndex } from '../../types/syntax/tree-index'

import { isSpreadSafeMember } from '../syntax/is-spread-safe-member'
import { isValuePosition } from '../syntax/is-value-position'
import { getChainRoot } from '../syntax/get-chain-root'

/**
 * Positions of the elements or members of each literal whose removal is not
 * narrowed, found once per literal.
 */
let wholeRemovals = new WeakMap<Node, ReadonlySet<number>>()

/**
 * Tells whether a replacement removes one element of a comma-separated list:
 * its text is empty and its node, as the list holds it, parentheses included,
 * is an element of an array literal, a member of an object literal or an
 * argument of a call or `new` in the runtime tree. The removal of an element or
 * a member is narrowed to it unless the copy of the literal that leaves it out
 * could not be built around it: in an array with a hole, which the copy would
 * read and fill, or for a member that a spread would change (see
 * `isSpreadSafeMember`). In a Svelte template no such removal is narrowed,
 * since the compiler reads class values as written. The removal of an argument
 * is never narrowed: it replaces the call, or the root of its optional chain
 * when an optional link at or below the call can skip it, as in `a?.b(c)`,
 * where the mutant switch cannot wrap the call alone (see `isValuePosition`).
 *
 * @param tree - Runtime tree of the file.
 * @param replacement - Replacement a mutator returned.
 * @param template - Whether the tree is the code of a Svelte template.
 * @returns The list, the position and the node that the removal replaces when
 *   it is not narrowed, with, for a literal, whether the removal is narrowed
 *   and how many removals of the literal are not, or null for any other
 *   replacement.
 */
export function findListRemoval(
  tree: TreeIndex,
  replacement: Replacement,
  template: boolean,
): ListRemoval | null {
  let slot = tree.slots.get(replacement.node)
  if (!slot || replacement.text !== '') {
    return null
  }
  let { parent, index } = slot
  if (index === null) {
    return null
  }
  if (parent?.type === 'CallExpression' || parent?.type === 'NewExpression') {
    let root = isValuePosition(tree, parent) ? null : getChainRoot(tree, parent)
    return { target: root ?? parent, kind: 'argument', list: parent, index }
  }
  if (
    parent?.type !== 'ArrayExpression' &&
    parent?.type !== 'ObjectExpression'
  ) {
    return null
  }
  let whole = wholeRemovals.get(parent)
  if (whole === undefined) {
    whole = findWholeRemovals(parent, template)
    wholeRemovals.set(parent, whole)
  }
  return {
    kind: parent.type === 'ArrayExpression' ? 'element' : 'property',
    narrow: !whole.has(index),
    copies: whole.size,
    target: parent,
    list: parent,
    index,
  }
}

/**
 * Finds the elements or members of a literal whose removal replaces the whole
 * literal: every element of an array with a hole, every member of an object
 * that a spread would change, and every one in a Svelte template.
 *
 * @param list - Array or object literal.
 * @param template - Whether the literal is in a Svelte template.
 * @returns Their positions in the literal.
 */
function findWholeRemovals(
  list: ObjectExpression | ArrayExpression,
  template: boolean,
): Set<number> {
  let positions = new Set<number>()
  if (list.type === 'ArrayExpression') {
    if (template || list.elements.includes(null)) {
      for (let [index, element] of list.elements.entries()) {
        if (element !== null) {
          positions.add(index)
        }
      }
    }
    return positions
  }
  for (let [index, member] of list.properties.entries()) {
    if (template || !isSpreadSafeMember(member)) {
      positions.add(index)
    }
  }
  return positions
}
