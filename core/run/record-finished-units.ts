import type { RunState } from '../../types/run/run-state'

import { indexIsolatedFacts } from './index-isolated-facts'
import { recordIsolatedUnit } from './record-isolated-unit'
import { joinBatchResults } from './join-batch-results'
import { applyBatchResult } from './apply-batch-result'

/**
 * Records in the cache what the units of an interrupted run proved that had
 * their final facts before the interrupt, by the rule of a run that ended:
 * those of a batch run (`RunningBatch.finished`) as a result without the other
 * units (`applyBatchResult`), which leaves the state of no use for more runs,
 * and those of an isolated run (`RunningUnits.finished`) one by one
 * (`recordIsolatedUnit`). A batch kill that the other units would have kept
 * out, as they decide its mutant first, does no harm: a later run takes it only
 * after the passes of every test before it (`applyCachedBatch`). Between runs
 * it records nothing, as the result of each is recorded whole.
 *
 * @param state - State of the run, whose cache is updated in place.
 * @throws Error - When the adapter reported an isolated unit more than once or
 *   one that the plan does not have; nothing is recorded then.
 */
export function recordFinishedUnits(state: RunState): void {
  if (state.runningBatch !== null) {
    let { confirming, finished, plan } = state.runningBatch
    let result = joinBatchResults(finished)
    applyBatchResult(state, { confirming, result, plan })
  }
  if (state.running === null) {
    return
  }
  let { requests, finished, plan } = state.running
  for (let [index, facts] of indexIsolatedFacts(finished, plan.units.length)) {
    recordIsolatedUnit(state, {
      request: requests[index]!,
      unit: plan.units[index]!,
      facts,
    })
  }
}
