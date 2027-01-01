import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

import type { MootantForksPool } from './types/mootant-forks-pool'

/**
 * Running watch of the finished units of one Vitest run.
 */
interface UnitEndWatch {
  /**
   * Ends the watch after a last look, so units that finished since the previous
   * look still count.
   *
   * @returns Names of the files of all units that finished.
   */
  stop(): ReadonlySet<string>
}

/**
 * Milliseconds between two looks at the finished units that no answer of a
 * worker asked for.
 */
const POLL_INTERVAL = 200

/**
 * Watches the `done` folder of a run, where a worker creates one file as each
 * unit or dry test file ends, and calls back once per new file with its name:
 * as a worker answers Vitest (`MootantForksPool.onAnswer`), which it does right
 * after, so an interrupt finds only units that run, and now and then, should
 * the answers not tell. A file that was seen is removed, so a look costs the
 * same however many units finished before. Without a callback nothing is
 * watched.
 *
 * @param directory - Work directory of the session.
 * @param pool - Pool of the session.
 * @param onUnitEnd - Called once per finished unit with the name of its file,
 *   if given.
 * @returns Watch to stop after the run.
 */
export function watchUnitEnds(
  directory: string,
  pool: Pick<MootantForksPool, 'onAnswer'>,
  onUnitEnd: ((name: string) => void) | undefined,
): UnitEndWatch {
  let seen = new Set<string>()
  if (onUnitEnd === undefined) {
    return { stop: () => seen }
  }
  let folder = path.join(directory, 'done')
  /**
   * Calls back for the units that finished since the last look.
   */
  function look(): void {
    for (let name of readdirSync(folder).toSorted()) {
      if (!seen.has(name)) {
        seen.add(name)
        remove(path.join(folder, name))
        onUnitEnd!(name)
      }
    }
  }
  let unsubscribe = pool.onAnswer(look)
  let timer = setInterval(look, POLL_INTERVAL)
  return {
    stop: () => {
      unsubscribe()
      clearInterval(timer)
      look()
      return seen
    },
  }
}

/**
 * Removes a file, unless the system refuses to, as Windows may while another
 * process has it open.
 *
 * @param file - Absolute path.
 */
function remove(file: string): void {
  try {
    rmSync(file, { force: true })
  } catch {}
}
