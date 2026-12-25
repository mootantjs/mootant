import type { BunUnit } from '../types/bun-unit'

import { SLOT_VARIABLES } from '../slot-variables'

/**
 * Gives the code of a unit the variables it would have without mootant: the
 * project's value of each variable that mootant started Bun with another value
 * for, as Bun itself has read them by now, and with `--parallel` the number of
 * the process.
 *
 * @param environment - Variables of the process.
 * @param unit - What the process runs.
 */
export function setProjectVariables(
  environment: NodeJS.ProcessEnv,
  unit: Pick<BunUnit, 'restore' | 'slot'>,
): void {
  for (let [name, value] of Object.entries(unit.restore)) {
    if (value === null) {
      Reflect.deleteProperty(environment, name)
    } else {
      environment[name] = value
    }
  }
  if (unit.slot !== null) {
    for (let name of SLOT_VARIABLES) {
      environment[name] = String(unit.slot)
    }
  }
}
