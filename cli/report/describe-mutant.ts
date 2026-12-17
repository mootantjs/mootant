import type { RunReportMutant } from '../../types/report/run-report'
import type { RunStatus } from '../../types/run/run-status'

/**
 * Words GitHub titles name the statuses to act on by.
 */
const STATUS_WORDS = new Map<RunStatus, string>([
  ['NoCoverage', 'no coverage'],
  ['Survived', 'survived'],
  ['Error', 'error'],
])

/**
 * Names the mutator of a mutant to act on and its status, as GitHub titles show
 * them, such as `comparison-operator (survived)`.
 *
 * @param mutant - Surviving, uncovered or errored mutant.
 * @returns Mutator and status.
 */
export function describeMutant(
  mutant: Pick<RunReportMutant, 'mutator' | 'status'>,
): string {
  return `${mutant.mutator} (${STATUS_WORDS.get(mutant.status)!})`
}
