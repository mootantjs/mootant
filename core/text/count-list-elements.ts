import type { Node } from 'oxc-parser'

/**
 * Counts the elements of a list expression.
 *
 * @param node - Array literal, sequence, or call or `new` expression.
 * @returns Number of its elements, holes included, or of its arguments.
 */
export function countListElements(node: Node): number {
  if (node.type === 'ArrayExpression') {
    return node.elements.length
  }
  if (node.type === 'SequenceExpression') {
    return node.expressions.length
  }
  return (node as { arguments: readonly Node[] }).arguments.length
}
