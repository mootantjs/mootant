import type { Node } from 'oxc-parser'

/**
 * Tells whether a value read from a node property is itself a node.
 *
 * @param value - Property value of a node.
 * @returns Whether the value is an object with a string `type`.
 */
export function isNode(value: unknown): value is Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  )
}
