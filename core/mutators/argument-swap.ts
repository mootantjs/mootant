import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  TSTypeAnnotation,
  CallExpression,
  ParamPattern,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'

import { isOptionalParameter } from './shared/is-optional-parameter'
import { getCalledFunction } from './shared/get-called-function'
import { getCallTarget } from './shared/get-call-target'
import { isOverridable } from './shared/is-overridable'
import { getParameters } from './shared/get-parameters'
import { isSymmetric } from './shared/is-symmetric'
import { isSameType } from './shared/is-same-type'
import { isReadOnly } from './shared/is-read-only'

/**
 * Two neighboring arguments of a call.
 */
interface ArgumentPair {
  /**
   * Function that the call runs.
   */
  called: ArrowFunctionExpression | FunctionNode

  /**
   * Position of the first argument.
   */
  index: number

  /**
   * The argument after the first one.
   */
  second: Node

  /**
   * The argument that comes first.
   */
  first: Node
}

/**
 * Swaps two neighboring arguments of a call, as if they had been mixed up: the
 * call still compiles, since their parameters have the same type. The types
 * must be known, so only a call of a function that the file shows is changed
 * (see `getCalledFunction`). A call of three arguments of one type gives two
 * mutants, one for each pair. A call with a spread gets nothing, as the
 * parameters of its arguments are unknown. Neither does a pair whose first
 * argument is outside the runtime tree, as the module path in `require(id,
 * base)` is.
 *
 * The whole call is replaced, or the optional chain around it, and the focus is
 * the two arguments with the text between them, so a comment stays in its
 * place. Each swap is solitary over both arguments, so the pipeline drops it
 * while a mutant inside one of them will run. A swap that changes nothing is
 * skipped (see `isSymmetric`). The mutants do not count for the solitary rule:
 * any test kills the swap in `assertInside(file, folder)`, which then throws
 * for valid input, and such a test also passes without the whole call.
 */
export let argumentSwap: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      CallExpression(node) {
        let { arguments: list } = node
        if (
          list.length < 2 ||
          list.some(({ type }) => type === 'SpreadElement')
        ) {
          return []
        }
        let called = getCalledFunction(node, context)
        if (!called) {
          return []
        }
        let parameters = getParameters(called)
        return list.slice(1).flatMap((second, index) => {
          let first = list[index]!
          return (
              syntax.isRuntimeNode(first) &&
                isInterchangeable(parameters[index], parameters[index + 1])
            ) ?
              [createSwap(node, { called, second, first, index }, context)]
            : []
        })
      },
    }
  },
  meta: {
    description:
      'Swaps two neighboring arguments whose parameters have the same type.',
    url: 'https://mootant.org/mutators/argument-swap',
    countsForSolitary: false,
  },
}

/**
 * Decides whether a swap is skipped: the mutant switch cannot wrap the replaced
 * node, or the function does the same with the arguments in either order. A
 * method that a subclass can override is not judged by its body, as the
 * subclass may use the arguments in another way. Nor is a function whose
 * arguments may have an effect: the swap also changes which of them runs first,
 * so `sum(next(), count)` and `sum(count, next())` may differ.
 *
 * @param node - Replaced node.
 * @param pair - The two arguments.
 * @param pair.called - Function that the call runs.
 * @param pair.second - The second argument.
 * @param pair.first - The first argument.
 * @param pair.index - Position of the first argument.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the swap is emitted.
 */
function getSkip(
  node: Node,
  { called, second, first, index }: ArgumentPair,
  context: MutatorContext,
): CoreNote | null {
  if (!context.syntax.isValuePosition(node)) {
    return {
      reason: 'Mootant cannot switch a mutant on for the call in this position',
      rule: 'invalid-target',
    }
  }
  return (
      !isOverridable(called, context) &&
        [first, second].every(item => isReadOnly(item, context)) &&
        isSymmetric(called, index, context)
    ) ?
      {
        reason:
          'the called function does the same with these arguments in either order',
        rule: 'symmetric-function',
      }
    : null
}

/**
 * Builds the swap of two arguments.
 *
 * @param call - Call expression.
 * @param pair - The two arguments.
 * @param context - Mutator context of the file.
 * @returns The replacement, skipped when the mutant switch cannot wrap the call
 *   or the swap changes nothing.
 */
function createSwap(
  call: CallExpression,
  pair: ArgumentPair,
  context: MutatorContext,
): Replacement {
  let { sourceCode } = context
  let { second, first } = pair
  let between = sourceCode.text.slice(first.end, second.start)
  let focus = {
    text: `${sourceCode.getText(second)}${between}${sourceCode.getText(first)}`,
    start: first.start,
    end: second.end,
  }
  let node = getCallTarget(call, context)
  let skip = getSkip(node, pair, context)
  return {
    text: sourceCode.editText(node, [focus]),
    solitary: [first, second],
    ...(skip && { skip }),
    focus,
    node,
  }
}

/**
 * Reads the type annotation of a parameter.
 *
 * @param parameter - Parameter of a function, if the function has one.
 * @returns The annotation, or null for a parameter without one, for a rest
 *   parameter, whose type is that of a list of arguments, and for a property
 *   that a constructor declares.
 */
function getType(parameter: ParamPattern | undefined): TSTypeAnnotation | null {
  if (
    !parameter ||
    parameter.type === 'TSParameterProperty' ||
    parameter.type === 'RestElement'
  ) {
    return null
  }
  let { typeAnnotation = null } =
    parameter.type === 'AssignmentPattern' ? parameter.left : parameter
  return typeAnnotation
}

/**
 * Tells whether the arguments of two parameters can change places in a call
 * that still compiles: the parameters have the same type, written the same way,
 * and both are optional or both are required, since the argument of an optional
 * one may be `undefined`.
 *
 * @param first - Parameter of the first argument, if the function has one.
 * @param second - Parameter of the second argument, if the function has one.
 * @returns Whether both types are known and the same.
 */
function isInterchangeable(
  first: ParamPattern | undefined,
  second: ParamPattern | undefined,
): boolean {
  let type = getType(first)
  let other = getType(second)
  return (
    type !== null &&
    other !== null &&
    isSameType(type, other) &&
    isOptionalParameter(first!) === isOptionalParameter(second!)
  )
}
