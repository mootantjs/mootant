import type { CallExpression, Node } from 'oxc-parser'

import { getMemberRoot } from './get-member-root'
import { getMemberPath } from './get-member-path'

/**
 * Reads the rune that a call calls, as the Svelte compiler reads it: the member
 * path of its callee, such as `$effect.pre`, when the name at its root is not
 * declared. A declared name, such as a parameter named `$effect`, makes the
 * call a plain one (see `createDeclarationCheck`).
 *
 * @param call - Call to read.
 * @param isDeclared - Tells whether the compiler reads a name as declared.
 * @returns The path joined with dots, or null when a part of the callee has no
 *   static name or its root is declared.
 */
export function readRunePath(
  call: CallExpression,
  isDeclared: (node: Node) => boolean,
): string | null {
  let path = getMemberPath(call.callee)
  if (path === null || isDeclared(getMemberRoot(call.callee))) {
    return null
  }
  return path.join('.')
}
