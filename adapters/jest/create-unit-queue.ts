import type { UnitQueue } from './types/unit-queue'

/**
 * Creates the queue that the slots of a session share when the units of one
 * test file may run at once. A slot runs units of one file, in their order,
 * until none of them waits. Then it takes the next file that no slot has
 * started, and once there is none it helps with the file that has the most
 * units waiting. So a file spreads over several slots only when a slot would
 * have nothing else to do, which keeps down the checks without mutants, one for
 * each file on each slot that ran it.
 *
 * @param files - Units of each test file in the order they start, by its path.
 * @returns The queue with every unit waiting.
 */
export function createUnitQueue<Unit>(
  files: ReadonlyMap<string, readonly Unit[]>,
): UnitQueue<Unit> {
  let waiting = Array.from(files.values(), units => [...units])
  let started = 0
  return {
    *take() {
      while (waiting.some(units => units.length > 0)) {
        let units =
          waiting[started] ??
          waiting.reduce(
            (longest, other) =>
              other.length > longest.length ? other : longest,
            waiting[0]!,
          )
        started += 1
        while (units.length > 0) {
          yield units.shift()!
        }
      }
    },
    stop() {
      for (let units of waiting) {
        units.length = 0
      }
    },
  }
}
