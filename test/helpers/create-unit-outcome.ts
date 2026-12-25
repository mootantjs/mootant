import type { VitestOutRecord } from '../../adapters/vitest/types/vitest-worker'
import type { UnitOutcome } from '../../adapters/vitest/types/unit-outcome'

/**
 * Creates what a claimed unit of a Vitest run left behind.
 *
 * @param records - What its worker wrote, in order.
 * @param outcome - What differs from a unit whose worker the watchdog left
 *   alone.
 * @returns The unit as `runPlan` gives it.
 */
export function createUnitOutcome(
  records: VitestOutRecord[],
  outcome: Partial<UnitOutcome> = {},
): UnitOutcome {
  return {
    readRecords: () => records,
    claimed: true,
    hung: null,
    pid: 1,
    ...outcome,
  }
}
