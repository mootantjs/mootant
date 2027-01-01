import type { VitestHandle } from './types/vitest-session-state'
import type { RunInputs } from '../../types/adapter/run-inputs'
import type { VitestOutRecord } from './types/vitest-worker'

import { readUnitInputs } from './read-unit-inputs'

/**
 * Creates a function that tells what a unit of a run read (`readUnitInputs`).
 * It looks once per unit, so the read as a unit ends, which is soon enough, as
 * Vite transformed all the unit loaded by then, spares the one after the run.
 *
 * @param handle - Live Vitest instance of the session.
 * @param units - Units of the run, in plan order.
 * @returns Function that takes the index of a unit and its end record, if it
 *   has one, and gives its inputs, or null when they are not known.
 */
export function createInputsReader(
  handle: VitestHandle,
  units: readonly { project: string; file: string }[],
): (
  unit: number,
  end: Extract<VitestOutRecord, { kind: 'end' }> | undefined,
) => Promise<RunInputs | null> {
  let tsconfigs = new Map<string, string[]>()
  let inputs = new Map<number, Promise<RunInputs | null>>()
  return (unit, end) => {
    let reading =
      inputs.get(unit) ??
      readUnitInputs(handle, { ...units[unit]!, tsconfigs }, end)
    inputs.set(unit, reading)
    return reading
  }
}
