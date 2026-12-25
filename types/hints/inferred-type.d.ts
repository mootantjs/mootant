import type { ValueClass } from './value-class'
import type { ValueKind } from './value-kind'

/**
 * What is known about the runtime type of an expression.
 */
export interface InferredType {
  /**
   * Kinds the value can have, without duplicates and sorted by name; null when
   * nothing is known.
   */
  kinds: readonly ValueKind[] | null

  /**
   * Kinds the value can surely have when `kinds` is unknown: those of the known
   * parts of a union with an unknown part, such as `null` in `User | null`
   * where `User` is imported, without duplicates and sorted by name. Omitted
   * when `kinds` is known or no part is.
   */
  knownKinds?: readonly ValueKind[]

  /**
   * Global class of every value but `null` and `undefined`, such as `Date` for
   * `Date | null`, by the constructor or the TypeScript type of the value. This
   * is a hint, not a proof that `instanceof` holds: TypeScript compares types
   * by their structure, so another class that implements `Map` fits that
   * annotation too. Omitted when no single class is known, as for `Date |
   * string` or an unknown type, and for `ReadonlyMap` and `ReadonlySet`, whose
   * values must not be written to.
   */
  className?: ValueClass
}
