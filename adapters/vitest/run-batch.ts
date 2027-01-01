import type { BatchResult } from '../../types/adapter/batch-result'
import type { VitestHandle } from './types/vitest-session-state'
import type { BatchPlan } from '../../types/adapter/batch-plan'
import type { RunInputs } from '../../types/adapter/run-inputs'
import type { UnitEnd } from '../../types/adapter/unit-end'

import { joinBatchResults } from '../../core/run/join-batch-results'
import { createInputsReader } from './create-inputs-reader'
import { buildBatchFacts } from './build-batch-facts'
import { runPlan } from './run-plan'

/**
 * Executes a batch plan in one Vitest run. Each unit gets its facts from what
 * its worker left (`buildBatchFacts`). A unit that ended reports what it read
 * (`createInputsReader`), unless its worker could not tell; with `onUnitFacts`
 * its facts are handed on right then.
 *
 * @param handle - Live Vitest instance of the session.
 * @param plan - Units to run.
 * @param onUnitFacts - Takes the facts of a unit that ended, if given.
 * @returns Tries, late errors and incomplete units.
 */
export async function runBatch(
  handle: VitestHandle,
  plan: BatchPlan,
  onUnitFacts?: (facts: BatchResult) => void,
): Promise<BatchResult> {
  let readInputs = createInputsReader(handle, plan.units)
  /**
   * Builds the facts of a unit with what it read, if it ended. Its records, far
   * larger than what stays of them, are free before that is known.
   *
   * @param unit - Index of the unit in the plan.
   * @param ended - Records of the unit, how its worker ended and the first
   *   unhandled error of the run, or null.
   * @returns The facts of the unit.
   */
  function describeUnit(
    unit: number,
    ended: Parameters<typeof buildBatchFacts>[1],
  ): Promise<BatchResult> {
    let facts = buildBatchFacts(unit, ended)
    let end = ended.records.find(record => record.kind === 'end')
    return addInputs(facts, unit, readInputs(unit, end))
  }
  let outcome = await runPlan(handle, {
    ...(onUnitFacts !== undefined && {
      settle: async ({ unit }, records) => {
        onUnitFacts(
          await describeUnit(unit, { error: null, hung: null, records }),
        )
      },
    }),
    describe: (unit, { records }): UnitEnd => {
      let end = records.find(record => record.kind === 'end')
      return end === undefined ? { unit } : { duration: end.duration, unit }
    },
    concurrency: plan.concurrency,
    units: plan.units,
    mode: 'batch',
  })
  let parts = await Promise.all(
    outcome.units.map(({ readRecords, hung }, unit) =>
      describeUnit(unit, {
        records: readRecords(),
        error: outcome.error,
        hung,
      }),
    ),
  )
  return joinBatchResults(parts)
}

/**
 * Adds what a unit read to its facts.
 *
 * @param facts - Facts of the unit, but what it read.
 * @param unit - Index of the unit in the plan.
 * @param reading - What the unit read, or null when it is not known.
 * @returns The facts of the unit.
 */
async function addInputs(
  facts: BatchResult,
  unit: number,
  reading: Promise<RunInputs | null>,
): Promise<BatchResult> {
  let inputs = await reading
  return inputs === null ? facts : { ...facts, inputs: [{ ...inputs, unit }] }
}
