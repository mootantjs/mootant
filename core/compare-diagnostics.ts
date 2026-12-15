import type { Diagnostic } from '../types/mutant/diagnostic'

import { compareCodeUnits } from './compare-code-units'

/**
 * Orders diagnostics by file, line, column, code and message. A missing file,
 * line or column sorts first.
 *
 * @param left - Diagnostic expected first.
 * @param right - Diagnostic expected second.
 * @returns A negative number when `left` sorts first, a positive number when
 *   `right` sorts first and 0 when both are equal.
 */
export function compareDiagnostics(
  left: Diagnostic,
  right: Diagnostic,
): number {
  return (
    compareNullable(left.file, right.file, compareCodeUnits) ||
    compareNullable(left.line, right.line, compareNumbers) ||
    compareNullable(left.column, right.column, compareNumbers) ||
    compareCodeUnits(left.code, right.code) ||
    compareCodeUnits(left.message, right.message)
  )
}

/**
 * Compares two values that may be null; null sorts first.
 *
 * @param left - Value expected first.
 * @param right - Value expected second.
 * @param compare - Order of two values that are not null.
 * @returns A negative number when `left` sorts first, a positive number when
 *   `right` sorts first and 0 when both are equal.
 */
function compareNullable<Value>(
  left: Value | null,
  right: Value | null,
  compare: (left: Value, right: Value) => number,
): number {
  if (left === null || right === null) {
    return Number(left !== null) - Number(right !== null)
  }
  return compare(left, right)
}

/**
 * Compares two numbers in ascending order.
 *
 * @param left - Number expected first.
 * @param right - Number expected second.
 * @returns The difference of the numbers.
 */
function compareNumbers(left: number, right: number): number {
  return left - right
}
