import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  AssignmentPattern,
  BindingIdentifier,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'

import { isGlobalIdentifier } from './shared/is-global-identifier'
import { getCalledFunction } from './shared/get-called-function'
import { getLiteralValue } from './shared/get-literal-value'

/**
 * Removes the last argument of a call when its parameter is optional, as if it
 * had been forgotten: the call still compiles and runs with the default. The
 * parameter must have a `?` or a default value, so only a call of a function
 * that the file shows is changed (see `getCalledFunction`). The replacement of
 * the argument with an empty text removes it with its comma. Each removal is
 * solitary over the argument, so the pipeline drops it while a mutant inside
 * the argument will run. A call with a spread gets nothing, as the parameter of
 * the argument is unknown, nor does a last argument `undefined`, which the
 * parameter gets without it too. The removal of an argument that repeats the
 * default value is skipped (see `getDefaultSkip`). The mutants do not count for
 * the solitary rule: a test that something did not happen, such as a file not
 * written with `dryRun`, kills them and also passes without the whole call.
 */
export let argumentRemoval: Mutator = {
  create(context) {
    let { syntax } = context
    return {
      CallExpression(node) {
        let { arguments: list } = node
        let argument = list.at(-1)
        if (
          !argument ||
          !syntax.isRuntimeNode(argument) ||
          list.some(({ type }) => type === 'SpreadElement') ||
          isGlobalIdentifier(
            syntax.unwrapExpression(argument),
            'undefined',
            context,
          )
        ) {
          return []
        }
        let called = getCalledFunction(node, context)
        let parameter =
          called ? getOptionalParameter(called, list.length - 1) : null
        if (!called || !parameter) {
          return []
        }
        let skip =
          isOverridable(called, context) ? null : (
            getDefaultSkip(argument, parameter, context)
          )
        return [
          {
            ...(skip && { skip }),
            solitary: [argument],
            node: argument,
            text: '',
          },
        ]
      },
    }
  },
  meta: {
    description:
      'Removes the last argument of a call when its parameter is optional.',
    url: 'https://mootant.org/mutators/argument-removal',
    countsForSolitary: false,
  },
}

/**
 * Decides whether the removal of an argument is skipped because the argument is
 * a literal equal to the default value of its parameter: the function gets the
 * same value without it. Objects and arrays are not compared.
 *
 * @param argument - Last argument of a call.
 * @param parameter - Optional parameter that takes it.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the removal is emitted.
 */
function getDefaultSkip(
  argument: Node,
  parameter: AssignmentPattern | BindingIdentifier,
  context: MutatorContext,
): CoreNote | null {
  if (parameter.type !== 'AssignmentPattern') {
    return null
  }
  let { sourceCode, syntax } = context
  let given = syntax.unwrapExpression(argument)
  let fallback = syntax.unwrapExpression(parameter.right)
  let value = getLiteralValue(given)
  let repeats =
    value === null ?
      isNullLiteral(given) && isNullLiteral(fallback)
    : Object.is(value, getLiteralValue(fallback))
  return repeats ?
      {
        reason: `the parameter is ${sourceCode.getText(fallback)} by default`,
        rule: 'default-option',
      }
    : null
}

/**
 * Finds the parameter that takes an argument when a call may leave it out: one
 * with a `?` or a default value. A `this` parameter takes no argument.
 *
 * @param called - Called function.
 * @param index - Position of the argument.
 * @returns The parameter, or null for a required or rest parameter and for an
 *   argument without one.
 */
function getOptionalParameter(
  called: ArrowFunctionExpression | FunctionNode,
  index: number,
): AssignmentPattern | BindingIdentifier | null {
  let parameter = called.params.filter(
    item => item.type !== 'Identifier' || item.name !== 'this',
  )[index]
  return (
      parameter?.type === 'AssignmentPattern' ||
        (parameter?.type === 'Identifier' &&
          (parameter as { optional?: boolean }).optional)
    ) ?
      parameter
    : null
}

/**
 * Tells whether a subclass may run in place of a function: a method that is
 * neither `private` nor `#private`. The parameters of the subclass may have
 * other default values.
 *
 * @param called - Called function.
 * @param context - Mutator context of the file.
 * @returns Whether the function is a method that a subclass can override.
 */
function isOverridable(
  called: ArrowFunctionExpression | FunctionNode,
  context: MutatorContext,
): boolean {
  let parent = context.sourceCode.getParent(called)
  return (
    parent?.type === 'MethodDefinition' &&
    parent.accessibility !== 'private' &&
    parent.key.type !== 'PrivateIdentifier'
  )
}

/**
 * Tells whether a node is the literal `null`, which `getLiteralValue` does not
 * tell from an expression that is not a literal.
 *
 * @param node - Expression, unwrapped.
 * @returns Whether the node is `null`.
 */
function isNullLiteral(node: Node): boolean {
  return node.type === 'Literal' && node.raw === 'null'
}
