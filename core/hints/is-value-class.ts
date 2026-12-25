import type { ValueClass } from '../../types/hints/value-class'

/**
 * Names of the classes that the type hints tell from other objects: a record,
 * so that the compiler checks it against `ValueClass` both ways.
 */
let valueClasses: Record<ValueClass, true> = {
  Date: true,
  Map: true,
  Set: true,
}

/**
 * Tells whether a name is that of a global class that `InferredType.className`
 * can hold. The caller checks that the name refers to the global one.
 *
 * @param name - Name of a type or of a constructor.
 * @returns Whether the name is `Date`, `Map` or `Set`.
 */
export function isValueClass(name: string): name is ValueClass {
  return Object.hasOwn(valueClasses, name)
}
