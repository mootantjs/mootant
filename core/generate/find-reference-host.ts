import type { Node } from 'oxc-parser'

import type { SourceRange } from '../../types/source/source-range'
import type { Replacement } from '../../types/mutator/replacement'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { NodeSlot } from '../../types/syntax/node-slot'

import { isValuePosition } from '../syntax/is-value-position'
import { readReplacementText } from './read-replacement-text'
import { unwrapExpression } from '../tree/unwrap-expression'
import { getContextSlot } from '../tree/get-context-slot'

/**
 * Finds the code that every branch of the mutant switch has to hold whole,
 * because the replacement leaves a name or a member where the code around it
 * reads more than a value, which is all that the conditional expression of the
 * switch gives. A call and a tag pass the object of a member on as `this`: with
 * the switch in place of the callee of `(own || handlers.ping)()`, the mutant
 * would call `handlers.ping` without its object. A called name counts too: only
 * by its name is `eval` a direct one, and a name stands for a member in a
 * `with` statement and wherever a compiler makes it one, as in a TypeScript
 * namespace and in a Svelte or Vue component. And `typeof` takes a name that
 * nothing declares, which throws anywhere else.
 *
 * That code is the call, the tagged template or the `typeof`. Where the switch
 * cannot wrap it either, it is the nearest code around it that the switch can:
 * the whole of an optional chain such as `(own || handlers.ping)?.()`, or the
 * `delete` around it. The replaced node is the first thing that any of this
 * code evaluates, so the switch decides at the same moment as in its place.
 *
 * @param replacement - Text for an expression in a value position.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text, language and program of the file.
 * @param file.tree - Runtime tree of the file.
 * @param reading - For a plugin mutator, the expression its text reads as where
 *   it stands, or null when it reads as none (see `readReplacementText`);
 *   omitted for a built-in mutator, whose text is read here, and only when its
 *   slot needs it.
 * @returns Range of that code, or null when the switch can stand in place of
 *   the node.
 */
export function findReferenceHost(
  replacement: Pick<Replacement, 'node' | 'text'>,
  file: { parsed: ParsedFile; tree: TreeIndex },
  reading?: Node | null,
): SourceRange | null {
  let { node, text } = replacement
  let { tree } = file
  let slot = getContextSlot(tree, node)
  if (!readsReference(slot)) {
    return null
  }
  let written =
    reading === undefined ? readReplacementText(text, node, file) : reading
  if (written === null || !isReference(written, slot.parent)) {
    return null
  }
  let host = slot.parent
  while (!isValuePosition(tree, host)) {
    host = getContextSlot(tree, host).parent!
  }
  return { start: host.start, end: host.end }
}

/**
 * Tells whether the code around a slot may read more than a value there: a call
 * reads its callee so, a tagged template its tag, and `typeof` its operand.
 *
 * @param slot - Context slot of a node in a value position, which in a tagged
 *   template is its tag.
 * @returns Whether the slot is one of these.
 */
function readsReference(slot: NodeSlot): slot is { parent: Node } & NodeSlot {
  let { parent, key } = slot
  switch (parent?.type) {
    case 'TaggedTemplateExpression':
      return true
    case 'UnaryExpression':
      return parent.operator === 'typeof'
    case 'CallExpression':
      return key === 'callee'
    default:
      return false
  }
}

/**
 * Tells whether a call, a tagged template or a `typeof` reads more than the
 * value of an expression: it is a name or, for all but `typeof`, a member.
 * Parentheses, TypeScript expression wrappers and an optional chain around
 * either change nothing.
 *
 * @param expression - Expression a replacement reads as.
 * @param parent - Call, tagged template or `typeof` it is written in.
 * @returns Whether a conditional expression cannot stand for the expression.
 */
function isReference(expression: Node, parent: Node): boolean {
  let inner = unwrapExpression(expression)
  if (inner.type === 'ChainExpression') {
    inner = unwrapExpression(inner.expression)
  }
  return (
    inner.type === 'Identifier' ||
    (inner.type === 'MemberExpression' && parent.type !== 'UnaryExpression')
  )
}
