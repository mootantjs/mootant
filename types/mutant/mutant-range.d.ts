import type { MutantKind } from './mutant-kind'
import type { Mutant } from './mutant'

/**
 * Mutants hosted around the same range of a file, with the groups of the ranges
 * inside it. The switched file hosts each group once. The range is the one that
 * the mutants replace, or a wider one that some of them need (see
 * `MutantHost`), and that of a group of removals of array elements or object
 * members is their literal, which they are hosted around together.
 */
export interface MutantRange {
  /**
   * Groups of the ranges inside this one, sorted by start.
   */
  children: MutantRange[]

  /**
   * Mutants of the range in list order, not empty.
   */
  mutants: Mutant[]

  /**
   * How the group is hosted: a conditional expression, an `if` statement, or a
   * conditional expression around an array or object literal with a copy of it
   * for the removals of its elements or members.
   */
  kind: MutantKind

  /**
   * Offset of the first code unit of the range.
   */
  start: number

  /**
   * Offset just past the last code unit of the range.
   */
  end: number
}
