import type { Node } from 'oxc-parser'

import { isEffectFree } from './is-effect-free'
import { walkTree } from '../tree/walk-tree'

/**
 * Child keys of an expression without effects that hold only TypeScript types.
 */
let typeKeys = new Set<string | null>(['typeAnnotation', 'typeArguments'])

/**
 * Tells whether evaluating an expression is free of effects (see
 * `isEffectFree`) even when a property may be a getter that changes state, as
 * one that moves a cursor does: the expression reads no property. A member in a
 * type, such as the key `[Symbol.iterator]`, is never read. Conversions such as
 * `valueOf` still do not count.
 *
 * @param node - Expression to check.
 * @returns Whether the expression has no effects and reads no property.
 */
export function isAccessorFree(node: Node): boolean {
  let free = isEffectFree(node)
  walkTree(node, (child, { key }) => {
    if (typeKeys.has(key)) {
      return false
    }
    if (child.type === 'MemberExpression') {
      free = false
    }
    return free
  })
  return free
}
