import type { InferredType } from '../../types/hints/inferred-type'
import type { ValueClass } from '../../types/hints/value-class'
import type { ValueKind } from '../../types/hints/value-kind'

import { createInferredType } from './create-inferred-type'

/**
 * Joins the types of the values an expression can take.
 *
 * @param types - Types to join.
 * @returns A type with every kind of every part, or the unknown type when any
 *   part is unknown or there is no part; an unknown type keeps the kinds of the
 *   parts that are known as `knownKinds`. A known type has a class when all its
 *   parts have that class, apart from those that are only `null` or
 *   `undefined`.
 */
export function unionInferredTypes(
  types: readonly InferredType[],
): InferredType {
  let classes = new Set<ValueClass | undefined>()
  let kinds: ValueKind[] = []
  let isKnown = true
  for (let type of types) {
    if (type.kinds === null) {
      isKnown = false
      kinds.push(...(type.knownKinds ?? []))
    } else {
      kinds.push(...type.kinds)
      if (type.kinds.some(kind => kind !== 'null' && kind !== 'undefined')) {
        classes.add(type.className)
      }
    }
  }
  let [className] = classes
  let joined = createInferredType(
    kinds,
    classes.size === 1 ? className : undefined,
  )
  if (isKnown) {
    return joined
  }
  return joined.kinds ? { knownKinds: joined.kinds, kinds: null } : joined
}
