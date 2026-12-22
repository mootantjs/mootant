import type { JSXOpeningElement } from 'oxc-parser'

import type { SourceCode } from '../../../types/source/source-code'

/**
 * Tells whether an element lies inside an `<svg>` element, whose descendants
 * draw shapes, gradients and animations. The walk goes through every ancestor,
 * such as the callback of a `map` call in braces, and stops at a
 * `<foreignObject>` element, whose content is HTML again. The `<svg>` element
 * itself is not its own descendant.
 *
 * @param element - Opening tag of the element.
 * @param source - Source and parent links.
 * @returns Whether an `<svg>` element encloses the element.
 */
export function isSvgDescendant(
  element: JSXOpeningElement,
  source: SourceCode,
): boolean {
  let node = source.getParent(source.getParent(element)!)
  while (node) {
    if (
      node.type === 'JSXElement' &&
      node.openingElement.name.type === 'JSXIdentifier' &&
      ['foreignObject', 'svg'].includes(node.openingElement.name.name)
    ) {
      return node.openingElement.name.name === 'svg'
    }
    node = source.getParent(node)
  }
  return false
}
