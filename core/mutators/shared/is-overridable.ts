import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
} from 'oxc-parser'

import type { MutatorContext } from '../../../types/mutator/mutator-context'

/**
 * Tells whether a subclass may run in place of a function: a method that is
 * neither `private` nor `#private`. What the function does with its arguments,
 * such as the default values it gives them, then says nothing about the
 * subclass.
 *
 * @param called - Called function.
 * @param context - Mutator context of the file.
 * @returns Whether the function is a method that a subclass can override.
 */
export function isOverridable(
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
