import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../../types/mutator/mutator-context'
import type { Binding } from '../../../types/syntax/binding'

import { getLogicalChain } from '../../syntax/get-logical-chain'
import { unwrapExpression } from '../../tree/unwrap-expression'
import { isNamePosition } from '../../tree/is-name-position'
import { isGlobalIdentifier } from './is-global-identifier'
import { getParameters } from './get-parameters'
import { isNumberType } from './is-number-type'
import { walkTree } from '../../tree/walk-tree'
import { isComparison } from './is-comparison'
import { isNode } from '../../tree/is-node'
import { isNegation } from './is-negation'
import { isAndOr } from './is-and-or'

/**
 * State of the comparison of a function with its copy.
 */
interface Comparison {
  /**
   * The two parameters that change places, each with the other one.
   */
  swapped: ReadonlyMap<Binding, Binding>

  /**
   * Mutator context of the file.
   */
  context: MutatorContext

  /**
   * Level of the compared nodes below the body or a parameter.
   */
  depth: number
}

/**
 * Operands that give the same result in any order.
 */
interface UnorderedOperands {
  /**
   * The operands, in source order.
   */
  operands: readonly Node[]

  /**
   * What is done with them: an operator, or `max` or `min` of `Math`.
   */
  operation: string
}

/**
 * Deepest level of nested nodes that the comparison reads: a function with a
 * deeper part is not symmetric, so a long sum cannot exhaust the call stack. A
 * `&&` or `||` chain of any length is one level, as its operands are collected
 * without recursion.
 */
const MAX_DEPTH = 100

/**
 * Operators whose operands may change places whatever their types.
 */
let commutativeOperators = new Set([
  '===',
  '!==',
  '==',
  '!=',
  '*',
  '&',
  '|',
  '^',
])

/**
 * Methods of `Math` whose arguments may change places.
 */
let commutativeMethods = new Set(['max', 'min'])

/**
 * Types of the nodes whose value is an object, compared by their source text.
 */
let textTypes = new Set<string>(['TemplateElement', 'Literal'])

/**
 * Keys of a node that hold its position or only types.
 */
let ignoredKeys = new Set<string | null>([
  'typeParameters',
  'typeAnnotation',
  'typeArguments',
  'returnType',
  'start',
  'end',
])

/**
 * Tells whether a function does the same when two neighboring arguments of a
 * call change places. The function is compared with its copy where the two
 * parameters stand for each other: the body and the other parameters must stay
 * the same, apart from types and from the order of operands that does not
 * matter (see `getUnorderedOperands`). A function that declares one of the two
 * parameters as a pattern, gives it a default value or reads its `arguments` is
 * not symmetric.
 *
 * The rule is simple on purpose and misses the symmetry of a call such as
 * `isEqual(a, b)` or of a union of two lists. It is a guess: it does not look
 * at the order in which the operands run, so `save(a) === 1 && save(b) === 1`
 * counts as symmetric.
 *
 * @param called - Called function.
 * @param index - Position of the first of the two arguments.
 * @param context - Mutator context of the file.
 * @returns Whether the order of the two arguments changes nothing.
 */
export function isSymmetric(
  called: ArrowFunctionExpression | FunctionNode,
  index: number,
  context: MutatorContext,
): boolean {
  let parameters = getParameters(called)
  let [first, second] = parameters
    .splice(index, 2)
    .map(parameter => context.sourceCode.getBinding(parameter))
  if (!first || !second) {
    return false
  }
  let comparison: Comparison = {
    swapped: new Map([
      [first, second],
      [second, first],
    ]),
    depth: 0,
    context,
  }
  let parts = [...parameters, called.body]
  return isSameValue(parts, parts, comparison) && !readsArguments(called)
}

/**
 * Finds the operands of an expression that may change places without a change
 * of its result: the sides of an equality, a product, a bitwise operation and a
 * sum of numbers, the parts of a `&&` or `||` chain of comparisons and
 * negations, which gives a boolean, and the arguments of the global `Math.max`
 * and `Math.min`.
 *
 * @param node - Node without wrappers.
 * @param context - Mutator context of the file.
 * @returns The operands with their operation, or null when their order matters
 *   and for any other node.
 */
function getUnorderedOperands(
  node: Node,
  context: MutatorContext,
): UnorderedOperands | null {
  if (node.type === 'BinaryExpression') {
    let { operator, right, left } = node
    return (
        commutativeOperators.has(operator) ||
          (operator === '+' &&
            isNumberType(context.hints.getType(left)) &&
            isNumberType(context.hints.getType(right)))
      ) ?
        { operands: [left, right], operation: operator }
      : null
  }
  if (isAndOr(node)) {
    let operands = getLogicalChain(node)
    let isBoolean = operands
      .map(unwrapExpression)
      .every(operand => isComparison(operand) || isNegation(operand))
    return isBoolean ? { operation: node.operator, operands } : null
  }
  if (node.type !== 'CallExpression') {
    return null
  }
  let callee = unwrapExpression(node.callee)
  return (
      callee.type === 'MemberExpression' &&
        !callee.computed &&
        commutativeMethods.has(callee.property.name) &&
        isGlobalIdentifier(unwrapExpression(callee.object), 'Math', context)
    ) ?
      { operation: callee.property.name, operands: node.arguments }
    : null
}

/**
 * Tells whether a node of the function and a node of its copy are the same once
 * the two parameters change places in the copy. A name is the same when it
 * refers to the same declaration, so the property `a` of `x.a` is no
 * parameter.
 *
 * @param left - Node of the function.
 * @param right - Node of the copy.
 * @param comparison - State of the comparison.
 * @returns Whether both nodes do the same.
 */
function isSame(left: Node, right: Node, comparison: Comparison): boolean {
  let { swapped, context, depth } = comparison
  if (depth > MAX_DEPTH) {
    return false
  }
  let { sourceCode } = context
  let original = unwrapExpression(left)
  let copy = unwrapExpression(right)
  let binding = sourceCode.getBinding(original)
  if (binding) {
    return (swapped.get(binding) ?? binding) === sourceCode.getBinding(copy)
  }
  if (textTypes.has(original.type)) {
    return sourceCode.getText(original) === sourceCode.getText(copy)
  }
  let inner = { ...comparison, depth: depth + 1 }
  let unordered = getUnorderedOperands(original, context)
  return unordered ?
      isSameInAnyOrder(unordered, getUnorderedOperands(copy, context), inner)
    : Object.keys(original).every(
        key =>
          ignoredKeys.has(key) ||
          isSameValue(
            Reflect.get(original, key),
            Reflect.get(copy, key),
            inner,
          ),
      )
}

/**
 * Tells whether a function reads its `arguments`, where the order of the
 * arguments shows. The `arguments` of a function inside it and a property of
 * that name, as in `command.arguments`, are not its own.
 *
 * @param called - Called function.
 * @returns Whether its parameters or body read `arguments`.
 */
function readsArguments(
  called: ArrowFunctionExpression | FunctionNode,
): boolean {
  let reads = false
  walkTree(called, (node, slot) => {
    if (
      ignoredKeys.has(slot.key) ||
      (node !== called &&
        (node.type === 'FunctionDeclaration' ||
          node.type === 'FunctionExpression'))
    ) {
      return false
    }
    if (
      node.type === 'Identifier' &&
      node.name === 'arguments' &&
      !isNamePosition(slot)
    ) {
      reads = true
    }
    return !reads
  })
  return reads
}

/**
 * Tells whether two expressions apply one operation to the same operands, which
 * may stand in another order.
 *
 * @param original - Operands of the function.
 * @param copy - Operands of the copy, or null when their order matters.
 * @param comparison - State of the comparison.
 * @returns Whether every operand has its own pair.
 */
function isSameInAnyOrder(
  original: UnorderedOperands,
  copy: UnorderedOperands | null,
  comparison: Comparison,
): boolean {
  if (
    copy?.operation !== original.operation ||
    copy.operands.length !== original.operands.length
  ) {
    return false
  }
  let rest = [...copy.operands]
  return original.operands.every(operand => {
    let index = rest.findIndex(item => isSame(operand, item, comparison))
    if (index === -1) {
      return false
    }
    rest.splice(index, 1)
    return true
  })
}

/**
 * Tells whether two values under one key of a node are the same: a node, a list
 * of nodes or a plain value such as an operator.
 *
 * @param left - Value of the function.
 * @param right - Value of the copy.
 * @param comparison - State of the comparison.
 * @returns Whether both values are the same.
 */
function isSameValue(
  left: unknown,
  right: unknown,
  comparison: Comparison,
): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    let others: unknown[] = right
    return (
      left.length === others.length &&
      left.every((item, index) => isSameValue(item, others[index], comparison))
    )
  }
  return isNode(left) && isNode(right) ?
      isSame(left, right, comparison)
    : left === right
}
