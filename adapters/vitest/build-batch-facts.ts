import type { BatchResult } from '../../types/adapter/batch-result'
import type { VitestOutRecord } from './types/vitest-worker'
import type { UnitRecords } from './types/unit-outcome'

/**
 * Turns the records of a batch unit into the part of the result that tells of
 * it, but what it read. A unit whose worker the watchdog stopped is `hang`, and
 * its last mutant try is reported as timed out; a unit without an end record is
 * `crash`; a unit the worker stopped after a timed-out try is `abandoned`.
 * Tries it did not run are missing. A unit whose suite hook or worker teardown
 * failed reports that error.
 *
 * @param unit - Index of the unit in the plan.
 * @param ended - Records of the unit, how its worker ended and the first
 *   unhandled error of the run, or null.
 * @returns Tries, late errors, the hook error and how the unit did not finish.
 */
export function buildBatchFacts(
  unit: number,
  ended: Pick<UnitRecords, 'records' | 'hung'> & { error: string | null },
): BatchResult {
  let { records, error, hung } = ended
  let facts: BatchResult = {
    hookErrors: [],
    incomplete: [],
    tries: [],
    late: [],
  }
  let end: Extract<VitestOutRecord, { kind: 'end' }> | null = null
  for (let record of records) {
    if (record.kind === 'test') {
      facts.tries.push(...record.tries.map(entry => ({ ...entry, unit })))
    } else if (record.kind === 'late') {
      let { message, mutant, test } = record
      facts.late.push({ message, mutant, test })
    } else {
      end = record
      if (record.hookError !== null) {
        facts.hookErrors.push({ message: record.hookError, unit })
      }
    }
  }
  if (hung !== null && end === null) {
    facts.incomplete.push({
      message: 'The worker ran past its time budget and was stopped.',
      reason: 'hang',
      unit,
    })
    if (hung.mutant !== null && hung.test !== null) {
      facts.tries.push({
        message:
          'This try ran past its time budget, and its worker was stopped.',
        duration: hung.budget,
        mutant: hung.mutant,
        test: hung.test,
        skipped: false,
        timedOut: true,
        failed: false,
        reached: true,
        covers: null,
        strays: [],
        hits: 0,
        unit,
      })
    }
  } else if (end === null) {
    facts.incomplete.push({
      message: error ?? 'The worker stopped without reporting.',
      reason: 'crash',
      unit,
    })
  } else if (end.abandoned) {
    facts.incomplete.push({
      message:
        'The worker skipped the rest of the unit after a test ran out of time.',
      reason: 'abandoned',
      unit,
    })
  }
  return facts
}
