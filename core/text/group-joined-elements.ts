import type { Node } from 'oxc-parser'

import type { ListExpression } from '../../types/syntax/list-expression'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TextEdit } from '../../types/source/text-edit'

import { getListRemovalRange } from './get-list-removal-range'
import { readsAsList } from './reads-as-list'

/**
 * Elements of a list that a removal between them may join: the first with a `<`
 * in it and the last with a `>`, or -1 when there is none.
 */
interface JoinBounds {
  /**
   * Position of the last element with a `>`.
   */
  close: number

  /**
   * Position of the first element with a `<`.
   */
  open: number
}

/**
 * Bounds of every list read so far, found once per list, so that the many
 * removals of a long literal cost one pass over its text.
 */
let joinBounds = new WeakMap<ListExpression, JoinBounds>()

/**
 * Finds the parentheses that keep the elements around a removed element of a
 * list apart. In TypeScript a `<` in an element before the removed one and a
 * `>` in an element after it may read as type arguments once the removal joins
 * them: without `x + 1`, `f(a < b, x + 1, c > (d))` reads as a call with the
 * one argument `a<b, c>(d)`. When the text without the element does not read as
 * a list one element shorter (see `readsAsList`), every element before the
 * removed one with a `<` in it gets parentheses, or its argument for a spread,
 * so that no `<` before the joint reaches past it: `f((a < b), c > (d))`. Only
 * a removal between an element with a `<` and a later one with a `>` is read; a
 * `<` of the callee or of a comment opens nothing that reaches an element. The
 * members of an object literal never read as type arguments. The check reads
 * the list as oxc does: a join that only the error recovery of TypeScript
 * makes, such as with `(c > (d))` after the joint, is not found.
 *
 * @param parsed - File the list belongs to.
 * @param node - Array, object, call or `new` expression.
 * @param index - Position of the removed element; it must not be a hole.
 * @returns Edits that put the elements in parentheses, none when the removal
 *   joins nothing.
 */
export function groupJoinedElements(
  parsed: ParsedFile,
  node: ListExpression,
  index: number,
): TextEdit[] {
  if (parsed.language !== 'typescript' || node.type === 'ObjectExpression') {
    return []
  }
  let { text } = parsed
  let elements: readonly (Node | null)[] =
    node.type === 'ArrayExpression' ? node.elements : node.arguments
  let bounds = joinBounds.get(node)
  if (bounds === undefined) {
    bounds = {
      close: elements.findLastIndex(element => includes(text, element, '>')),
      open: elements.findIndex(element => includes(text, element, '<')),
    }
    joinBounds.set(node, bounds)
  }
  if (bounds.open === -1 || index <= bounds.open || index >= bounds.close) {
    return []
  }
  let removed = getListRemovalRange(parsed, node, index)
  if (
    readsAsList(
      text.slice(node.start, removed.start) + text.slice(removed.end, node.end),
      { count: elements.length - 1, type: node.type },
      parsed.lang,
    )
  ) {
    return []
  }
  return elements
    .slice(0, index)
    .filter((element): element is Node => includes(text, element, '<'))
    .map(element => {
      let grouped =
        element.type === 'SpreadElement' ? element.argument : element
      return {
        text: `(${text.slice(grouped.start, grouped.end)})`,
        start: grouped.start,
        end: grouped.end,
      }
    })
}

/**
 * Tells whether the text of an element holds a character.
 *
 * @param text - Text of the file.
 * @param element - Element of a list, or null for a hole.
 * @param character - Character to look for.
 * @returns Whether the element is not a hole and holds the character.
 */
function includes(
  text: string,
  element: Node | null,
  character: string,
): boolean {
  return (
    element !== null &&
    text.slice(element.start, element.end).includes(character)
  )
}
