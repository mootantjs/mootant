import type { BatchResult } from '../../types/adapter/batch-result'

/**
 * Splits the result of a batch run into one per unit. Late errors are left out,
 * as they do not name their unit.
 *
 * @param result - Result of a batch run.
 * @param units - Number of units of its plan.
 * @returns Results that each tell of one unit, in plan order.
 */
export function splitBatchResult(
  result: BatchResult,
  units: number,
): BatchResult[] {
  let parts = Array.from({ length: units }, (): BatchResult => ({
    ...(result.inputs && { inputs: [] }),
    hookErrors: [],
    incomplete: [],
    tries: [],
    late: [],
  }))
  for (let entry of result.hookErrors) {
    parts[entry.unit]!.hookErrors.push(entry)
  }
  for (let entry of result.incomplete) {
    parts[entry.unit]!.incomplete.push(entry)
  }
  if (result.inputs !== undefined) {
    for (let entry of result.inputs) {
      parts[entry.unit]!.inputs!.push(entry)
    }
  }
  for (let entry of result.tries) {
    parts[entry.unit]!.tries.push(entry)
  }
  return parts
}
