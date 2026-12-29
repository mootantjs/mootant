import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  ParamPattern,
} from 'oxc-parser'

/**
 * Lists the parameters of a function that take the arguments of a call, in
 * order, so the parameter of an argument has its position. A `this` parameter
 * only gives a type and takes no argument.
 *
 * @param called - Called function.
 * @returns Its parameters without `this`, a rest parameter included.
 */
export function getParameters(
  called: ArrowFunctionExpression | FunctionNode,
): ParamPattern[] {
  return called.params.filter(
    parameter => parameter.type !== 'Identifier' || parameter.name !== 'this',
  )
}
