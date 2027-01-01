import type { IsolatedRequest, RunState } from '../../types/run/run-state'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { IsolatedUnit } from '../../types/adapter/isolated-plan'
import type { MutantVerdict } from '../../types/run/mutant-state'

import { readIsolatedUnit } from './read-isolated-unit'
import { getUnitEvidence } from './get-unit-evidence'

/**
 * Reads what an isolated unit tells of its mutant and records it in the cache
 * of the run, unless it decided nothing or waits for another run of the unit,
 * as a timeout, a crash or a kill may (`getUnitEvidence`). No other code
 * records the evidence of isolated units.
 *
 * @param state - State of the run, whose cache is updated in place.
 * @param ran - The unit, its request and what the adapter reported.
 * @param ran.request - Mutant and test file key of the unit.
 * @param ran.unit - Unit of the plan.
 * @param ran.facts - Facts the adapter reported for it.
 * @returns The verdict of the unit (`readIsolatedUnit`) and its evidence.
 */
export function recordIsolatedUnit(
  state: RunState,
  ran: { request: IsolatedRequest; facts: IsolatedFacts; unit: IsolatedUnit },
): {
  evidence: ReturnType<typeof getUnitEvidence>
  verdict: MutantVerdict | 'survived' | null
} {
  let { request, facts, unit } = ran
  let mutant = state.mutants.get(unit.mutant)!
  let verdict = readIsolatedUnit(state, mutant, ran)
  let evidence = getUnitEvidence(verdict, request)
  if (verdict !== null && evidence !== 'confirming') {
    state.cache?.recordUnit(mutant, request.file, {
      inputs: facts.inputs,
      verdict,
    })
  }
  return { evidence, verdict }
}
