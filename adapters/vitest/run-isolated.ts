import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type { IsolatedPlan } from '../../types/adapter/isolated-plan'
import type { VitestHandle } from './types/vitest-session-state'
import type { UnitRecords } from './types/unit-outcome'

import { listTellingTries } from '../shared/list-telling-tries'
import { buildIsolatedFacts } from './build-isolated-facts'
import { createInputsReader } from './create-inputs-reader'
import { runInPool } from '../shared/run-in-pool'
import { runPlan } from './run-plan'

/**
 * Most units whose records are in memory at once after a run.
 */
const READ_LIMIT = 16

/**
 * Executes isolated units in one Vitest run, each on its whole test file and
 * the worker's teardown. A unit no worker claimed has no facts; a claimed unit
 * gets its facts from what its worker left (`buildIsolatedFacts`), with the
 * tries that can change its verdict (`listTellingTries`), as the unit ends too,
 * for the context's `onUnitEnd`. A unit that ended reports what it read
 * (`createInputsReader`); with `onUnitFacts` its facts are handed on right
 * then.
 *
 * @param handle - Live Vitest instance of the session.
 * @param plan - Units to run.
 * @param onUnitFacts - Takes the final facts of a unit that ended, if given.
 * @returns Facts of the units that ran.
 */
export async function runIsolated(
  handle: VitestHandle,
  plan: IsolatedPlan,
  onUnitFacts?: (facts: IsolatedFacts) => void,
): Promise<IsolatedResult> {
  let readInputs = createInputsReader(handle, plan.units)
  /**
   * Builds the facts of a claimed unit, but what it read.
   *
   * @param unit - Index of the unit in the plan.
   * @param ended - Records of the unit and how its worker ended.
   * @returns Facts of the unit.
   */
  function describeUnit(unit: number, ended: UnitRecords): IsolatedFacts {
    let facts = buildIsolatedFacts(handle, unit, ended)
    facts.tests = listTellingTries(facts)
    return facts
  }
  let outcome = await runPlan<{ facts: IsolatedFacts; unit: number }>(handle, {
    ...(onUnitFacts !== undefined && {
      settle: async ({ facts, unit }, records) => {
        let end = records.find(record => record.kind === 'end')
        onUnitFacts({ ...facts, inputs: await readInputs(unit, end) })
      },
    }),
    describe: (unit, ended) => ({ facts: describeUnit(unit, ended), unit }),
    units: plan.units,
    mode: 'isolated',
  })
  let units = await runInPool(
    outcome.units.map(({ readRecords, claimed, hung, pid }, unit) => ({
      run: async (): Promise<IsolatedFacts[]> => {
        if (!claimed) {
          return []
        }
        let records = readRecords()
        let facts = describeUnit(unit, { records, hung, pid })
        let end = records.find(record => record.kind === 'end')
        if (end !== undefined) {
          facts.inputs = await readInputs(unit, end)
        }
        return [facts]
      },
      key: String(unit),
    })),
    READ_LIMIT,
  )
  return { units: units.flat() }
}
