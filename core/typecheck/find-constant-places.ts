import type { Node } from 'oxc-parser'

import type { ParsedSource } from '../../types/source/parsed-source'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { NodeSlot } from '../../types/syntax/node-slot'

import { getEnclosingFunction } from '../syntax/get-enclosing-function'
import { getContextSlot } from '../tree/get-context-slot'
import { indexTree } from '../tree/index-tree'

/**
 * Statements whose whole test TypeScript reads as a constant when it is a bare
 * `true` or `false`.
 */
const STATEMENTS = new Set([
  'DoWhileStatement',
  'WhileStatement',
  'ForStatement',
  'IfStatement',
])

/**
 * Keys of the slots that hold a value no test reads, by the type of their
 * parent.
 */
const VALUES = new Map([
  ['JSXExpressionContainer', 'expression'],
  ['PropertyDefinition', 'value'],
  ['ArrayExpression', 'elements'],
  ['CallExpression', 'arguments'],
  ['AssignmentPattern', 'right'],
  ['NewExpression', 'arguments'],
  ['Property', 'value'],
])

/**
 * Finds where a `true` or `false` that a mutant writes in place of an
 * expression can be type-checked. One place is the whole test of an `if`, a
 * `while` or a `do`, or of a `for` without an update: TypeScript reads a bare
 * constant there, marks the code it cuts off as never reached, and the type
 * check tells the errors in such code apart. The others hold a value no test
 * reads, with parentheses and TypeScript expression wrappers looked through: an
 * argument, an element, the value of a property, a JSX attribute or a class
 * field, a default value, the right side of an `=` that is a statement of its
 * own, the initializer of a `let` or a `var`, and the returned value of a
 * function with a declared return type. Elsewhere a constant may cut off code
 * that TypeScript still reads as reached, with the types the replaced value no
 * longer narrows: in the test of a conditional expression, in an operand of
 * `&&`, `||`, `??` or `!`, in a test in extra parentheses, in the test of a
 * `for` with an update, which it cuts off unmarked, in the right side of an `=`
 * whose value a test reads, in a `const` that a test reads in its place, or in
 * the returned value of a function whose type predicate TypeScript infers.
 *
 * @param parsed - Parsed file, whose every script is searched.
 * @returns End offsets of such places by their start offsets in the file.
 */
export function findConstantPlaces(
  parsed: ParsedSource,
): Map<number, Set<number>> {
  let places = new Map<number, Set<number>>()
  for (let { program } of parsed.scripts) {
    let tree = indexTree(program)
    for (let [node, slot] of tree.slots) {
      if (isStatementTest(slot) || isFreeValue(tree, node)) {
        let ends = places.get(node.start) ?? new Set<number>()
        ends.add(node.end)
        places.set(node.start, ends)
      }
    }
  }
  return places
}

/**
 * Tells whether a node holds a value no test reads.
 *
 * @param tree - Runtime tree of the file.
 * @param node - Node of the runtime tree.
 * @returns Whether the node is such a value.
 */
function isFreeValue(tree: TreeIndex, node: Node): boolean {
  let { parent, key } = getContextSlot(tree, node)
  switch (parent?.type) {
    case 'ArrowFunctionExpression':
      return key === 'body' && parent.expression && parent.returnType !== null
    case 'AssignmentExpression':
      return (
        key === 'right' &&
        parent.operator === '=' &&
        getContextSlot(tree, parent).parent?.type === 'ExpressionStatement'
      )
    case 'VariableDeclarator': {
      let declaration = tree.slots.get(parent)!.parent
      return (
        key === 'init' &&
        declaration?.type === 'VariableDeclaration' &&
        (declaration.kind === 'let' || declaration.kind === 'var')
      )
    }
    case 'ReturnStatement':
      return !!getEnclosingFunction(tree, parent)?.returnType
    default:
      return parent !== null && VALUES.get(parent.type) === key
  }
}

/**
 * Tells whether a node is the whole test of a statement whose code that a
 * constant cuts off TypeScript marks as never reached.
 *
 * @param slot - Raw slot of the node.
 * @returns Whether the node is such a test.
 */
function isStatementTest({ parent, key }: NodeSlot): boolean {
  return (
    key === 'test' &&
    parent !== null &&
    STATEMENTS.has(parent.type) &&
    (parent.type !== 'ForStatement' || parent.update === null)
  )
}
