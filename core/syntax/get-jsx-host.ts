import type { JSXFragment, JSXElement, Node } from 'oxc-parser'

import type { TreeIndex } from '../../types/syntax/tree-index'

import { isValuePosition } from './is-value-position'

/**
 * Finds the element or fragment whose text carries a change to a JSX node: the
 * node the mutant switch wraps in place of the changed one. An element or
 * fragment carries a change of itself in a value position and among children,
 * where the switch puts it in braces. A change of an attribute, a spread
 * attribute, an opening tag, a text or an expression container among children,
 * or of an element or fragment that is the value of an attribute, is carried by
 * the nearest element or fragment around the node that is a value or a child,
 * so the field of a large form does not take a copy of the form. Removing an
 * element or fragment from children, which an empty text for it or for its
 * self-closing tag asks for, and writing any text in its place that is not
 * exactly one element or fragment are carried by the host of its parent instead
 * (see `placeJsxReplacement`), since they change the children of the parent.
 *
 * @param tree - Runtime tree.
 * @param node - JSX node a mutator wants to replace.
 * @returns Its host, or null: for a node that is not JSX or lies outside the
 *   runtime tree; for a JSX node of any other type than those above, such as a
 *   closing tag, a tag or attribute name, a tag of a fragment, an empty
 *   expression or a spread child; for an expression container that is the value
 *   of an attribute; and for JSX with no element or fragment that can carry the
 *   change, such as JSX in the operand of `delete`.
 */
export function getJsxHost(
  tree: TreeIndex,
  node: Node,
): JSXFragment | JSXElement | null {
  let slot = tree.slots.get(node)
  if (!slot) {
    return null
  }
  switch (node.type) {
    case 'JSXExpressionContainer':
      if (slot.key !== 'children') {
        return null
      }
      break
    case 'JSXSpreadAttribute':
    case 'JSXOpeningElement':
    case 'JSXAttribute':
    case 'JSXText':
      break
    case 'JSXFragment':
    case 'JSXElement':
      if (slot.key === 'children' || isValuePosition(tree, node)) {
        return node
      }
      if (slot.parent?.type !== 'JSXAttribute') {
        return null
      }
      break
    default:
      return null
  }
  let { parent } = slot
  while (parent) {
    let outer = tree.slots.get(parent)!
    if (
      (parent.type === 'JSXElement' || parent.type === 'JSXFragment') &&
      (outer.key === 'children' || isValuePosition(tree, parent))
    ) {
      return parent
    }
    ;({ parent } = outer)
  }
  return null
}
