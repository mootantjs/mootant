import type { ListExpression } from '../../types/syntax/list-expression'
import type { ParsedFile } from '../../types/source/parsed-file'

import { getListRemovalRange } from './get-list-removal-range'
import { groupJoinedElements } from './group-joined-elements'
import { editText } from './edit-text'

/**
 * Builds the text of a list expression with one element removed: an array
 * element, an object member or a call argument, with the comma next to it (see
 * `getListRemovalRange`). In TypeScript the elements before it that the removal
 * would join with the elements after it into type arguments get parentheses:
 * without `x + 1`, `f(a < b, x + 1, c > (d))` gives `f((a < b), c > (d))`, not
 * the call `a<b, c>(d)` (see `groupJoinedElements`).
 *
 * @param parsed - File the node belongs to.
 * @param node - Array, object, call or `new` expression.
 * @param index - Position of the element to remove; it must not be a hole.
 * @returns Text of the node without the element.
 * @throws RangeError - When no element exists at the index.
 */
export function removeListElement(
  parsed: ParsedFile,
  node: ListExpression,
  index: number,
): string {
  return editText(parsed, node, [
    { ...getListRemovalRange(parsed, node, index), text: '' },
    ...groupJoinedElements(parsed, node, index),
  ])
}
