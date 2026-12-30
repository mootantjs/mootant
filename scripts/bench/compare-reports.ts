import { createHash } from 'node:crypto'

import type { BenchReport } from './types/bench-report'

/**
 * Lists what a report has in another way than the base: mutants that only one
 * of them has, verdicts and runs of the test runner. A line about mutants of
 * one side counts them by mutator and ends with a digest of their ids and
 * verdicts, so it stands for exactly these mutants with these verdicts.
 *
 * @param base - Report of the base.
 * @param head - Report to compare with it.
 * @returns A line for each difference, none when the reports agree.
 */
export function compareReports(base: BenchReport, head: BenchReport): string[] {
  let changed: string[] = []
  for (let [id, { verdict, mutator, place }] of base.mutants) {
    let other = head.mutants.get(id)
    if (other && other.verdict !== verdict) {
      changed.push(
        `${mutator} ${id} at ${place}: ${verdict} → ${other.verdict}`,
      )
    }
  }
  if (base.runs !== head.runs) {
    changed.push(`test runs: ${base.runs} → ${head.runs}`)
  }
  return [
    ...countMissing(base, head, 'removed'),
    ...countMissing(head, base, 'added'),
    ...changed,
  ]
}

/**
 * Counts the mutants that the other report lacks by mutator.
 *
 * @param report - Report with the mutants.
 * @param other - Report that may lack them.
 * @param change - What happened to them from the base to the head.
 * @returns A line for each mutator.
 */
function countMissing(
  report: BenchReport,
  other: BenchReport,
  change: string,
): string[] {
  let ids = new Map<string, string[]>()
  for (let [id, { mutator, verdict }] of report.mutants) {
    if (!other.mutants.has(id)) {
      let group = ids.get(mutator) ?? []
      group.push(`${id} ${verdict}`)
      ids.set(mutator, group)
    }
  }
  return Array.from(ids, ([mutator, missing]) => {
    let digest = createHash('sha256')
      .update(missing.toSorted().join('\n'))
      .digest('hex')
    return `${mutator}: ${missing.length} ${change} (${digest.slice(0, 12)})`
  })
}
