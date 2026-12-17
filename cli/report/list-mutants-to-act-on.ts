import type { RunReportMutant, RunReport } from '../../types/report/run-report'

import { ACTIONABLE_STATUSES } from './actionable-statuses'
import { sortByLocation } from './sort-by-location'

/**
 * Lists the mutants to act on in the order the text report does: the survivors,
 * then the mutants without coverage, then the errors, each by location
 * (`sortByLocation`).
 *
 * @param report - Report of a run.
 * @returns Surviving, uncovered and errored mutants.
 */
export function listMutantsToActOn(report: RunReport): RunReportMutant[] {
  let ranks = new Map(
    ACTIONABLE_STATUSES.map((status, rank) => [status, rank] as const),
  )
  return sortByLocation(
    report.mutants.filter(mutant => ranks.has(mutant.status)),
  ).toSorted(
    (left, right) => ranks.get(left.status)! - ranks.get(right.status)!,
  )
}
