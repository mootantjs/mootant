import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { ProcessWatch } from '../shared/types/process-watch'
import type { BunRecord } from './types/bun-record'

import { listOpenTests } from './list-open-tests'

/**
 * Computes the deadline of a test process of a dry run, which moves on with
 * each record: from the arrival of the last one it has the budget of a test and
 * the longest limit of the tests that run, or, between tests, the budget of a
 * file for loading and suite hooks. The limits of hooks are not known.
 *
 * @param watch - Records so far and when the last one arrived.
 * @param timeouts - Budgets of the dry run.
 * @returns Epoch milliseconds.
 */
export function getDryDeadline(
  watch: ProcessWatch<BunRecord>,
  timeouts: DryRunRequest['timeouts'],
): number {
  let limits = listOpenTests(watch.records).map(({ timeout }) => timeout)
  return (
    watch.last +
    (limits.length === 0 ? timeouts.file : timeouts.test + Math.max(...limits))
  )
}
