import type { BatchResult } from '../../types/adapter/batch-result'

/**
 * Joins what a batch run reported of its units, each apart, into one result.
 *
 * @param parts - Results that each tell of some units of one plan, and no two
 *   of the same unit.
 * @returns Result that tells of all these units, in the order of the parts.
 */
export function joinBatchResults(parts: readonly BatchResult[]): BatchResult {
  return {
    hookErrors: parts.flatMap(part => part.hookErrors),
    incomplete: parts.flatMap(part => part.incomplete),
    inputs: parts.flatMap(part => part.inputs ?? []),
    tries: parts.flatMap(part => part.tries),
    late: parts.flatMap(part => part.late),
  }
}
