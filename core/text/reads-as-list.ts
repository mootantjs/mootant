import type { Node } from 'oxc-parser'

import type { ParsedFile } from '../../types/source/parsed-file'

import { countListElements } from './count-list-elements'
import { parseExpression } from './parse-expression'

/**
 * Tells whether the text of a list expression, a call or `new` expression, an
 * array literal or a sequence, reads as a list of the same kind with as many
 * elements as expected. In TypeScript a `<` in one element and a `>` in a later
 * one may read as type arguments instead and join the elements between them:
 * `f(a < b, c > (d))` is a call with the one argument `a<b, c>(d)`.
 *
 * @param text - Text of the list expression.
 * @param expected - List the text should read as.
 * @param expected.type - Type of its node.
 * @param expected.count - Number of its elements.
 * @param lang - Language of the file.
 * @returns Whether the text reads as such a list.
 */
export function readsAsList(
  text: string,
  expected: { type: Node['type']; count: number },
  lang: ParsedFile['lang'],
): boolean {
  let reading: undefined | Node = parseExpression(text, lang)?.expression
  if (reading?.type === 'ChainExpression') {
    reading = reading.expression
  }
  return (
    reading?.type === expected.type &&
    countListElements(reading) === expected.count
  )
}
