import type { Node } from 'oxc-parser'

import type { TypeInference } from '../../types/hints/type-inference'

/**
 * Finds the innermost node that declares a type parameter of the name and
 * contains the reference.
 *
 * @param type - Node that refers to the name: a type reference or a type in an
 *   extends clause.
 * @param name - Referenced name.
 * @param inference - Recursion context of the provider.
 * @returns The owner, or undefined when no type parameter of the name is in
 *   scope.
 */
export function findTypeParameterOwner(
  type: Node,
  name: string,
  inference: TypeInference,
): undefined | Node {
  let owners = inference.scopes.typeParameters.get(name) ?? []
  return owners.findLast(
    owner => owner.start <= type.start && type.end <= owner.end,
  )
}
