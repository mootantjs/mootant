import type { RunStatus } from '../../types/run/run-status'

/**
 * Statuses of the mutants to act on, in the order the text report lists them; a
 * report lists only these unless it lists every mutant.
 */
export const ACTIONABLE_STATUSES: readonly RunStatus[] = [
  'Survived',
  'NoCoverage',
  'Error',
]
