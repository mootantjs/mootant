/**
 * Gives the median of an odd number of values.
 *
 * @param values - Values in any order.
 * @returns The value in the middle.
 */
export function getMedian(values: number[]): number {
  return values.toSorted((left, right) => left - right)[
    Math.floor(values.length / 2)
  ]!
}
