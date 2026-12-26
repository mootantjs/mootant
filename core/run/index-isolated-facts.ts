import { inspect } from 'node:util'

import type { IsolatedFacts } from '../../types/adapter/isolated-result'

import { pluralize } from '../text/pluralize'

/**
 * Finds the facts of each unit of an isolated plan in what the adapter
 * reported, in any order. A unit without facts is left out: the core plans it
 * once more. An index that the plan does not have stops the run, and so do two
 * entries for one unit, since their order would choose the verdict; equal ones
 * do too, so that the fault of the adapter shows. The message quotes an index
 * that is a string, such as a key of `for...in`, to tell it from the number.
 *
 * @param units - Facts the adapter reported.
 * @param planned - Number of units of the plan.
 * @returns Facts by the index of their unit in the plan.
 * @throws Error - When an entry has the index of an earlier one or an index
 *   that the plan does not have.
 */
export function indexIsolatedFacts(
  units: readonly IsolatedFacts[],
  planned: number,
): Map<number, IsolatedFacts> {
  let index = new Map<number, IsolatedFacts>()
  for (let facts of units) {
    let { unit } = facts
    if (!Number.isSafeInteger(unit) || unit < 0 || unit >= planned) {
      throw new Error(
        `The test runner adapter is invalid: "runIsolated" reported unit ${inspect(unit)}, which is not an index of its plan of ${pluralize(planned, 'unit')}.`,
      )
    }
    if (index.has(unit)) {
      throw new Error(
        `The test runner adapter is invalid: "runIsolated" reported unit ${unit} more than once.`,
      )
    }
    index.set(unit, facts)
  }
  return index
}
