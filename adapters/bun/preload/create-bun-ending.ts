import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { InputTracking } from '../../shared/types/input-tracking'
import type { BunTracker } from '../types/bun-tracker'
import type { BunSwitch } from '../types/bun-switch'
import type { BunWriter } from '../types/bun-writer'

import { countLate } from '../../shared/preload/count-late'

/**
 * `Object.keys` as this module loads.
 */
let { keys } = Object

/**
 * Writers of the last records of a unit (`createBunEnding`).
 */
interface BunEnding {
  /**
   * Whether the record of the end was written.
   */
  ended: boolean

  /**
   * Writes the record of the exit, after that of the end if none was written.
   */
  exit(): void

  /**
   * Writes the record of the end once.
   */
  end(): void
}

/**
 * Creates the writers of the last records of a unit: `end`, once all tests ran
 * or at the latest as the process exits, with what the code read and loaded and
 * what no test covers, and `exit`, whose event comes at a normal end only in
 * files that use `node:test`. Some code still runs after the end, as the last
 * hooks of the project's preloads: what it reads, and in a dry run what it
 * evaluates, goes to `late` records (`countLate`).
 *
 * @param options - Parts of the unit.
 * @param options.runtime - Mutant runtime of the process.
 * @param options.tracker - Tracker of the tests.
 * @param options.modules - What the switch knows of the modules.
 * @param options.inputs - Tracking of what the code reads.
 * @param options.writer - Writer of records.
 * @param options.cache - Bun's cache of modules, by key.
 * @returns The writers.
 */
export function createBunEnding(options: {
  inputs: Pick<InputTracking, 'follow' | 'owns'>
  runtime: MutantRuntime
  tracker: BunTracker
  modules: BunSwitch
  writer: BunWriter
  cache: object
}): BunEnding {
  let { runtime, tracker, modules, inputs, writer, cache } = options
  let ending: BunEnding = {
    end: () => {
      if (ending.ended) {
        return
      }
      ending.ended = true
      let covers = tracker.covers === null ? null : [...tracker.covers]
      let cached = keys(cache)
      writer.write({
        ...inputs.follow(read => {
          writer.write({ ...read, kind: 'late', covers: [], hits: 0 })
        }),
        required: cached.filter(
          key => !modules.asked.has(key) && !inputs.owns(key.split('?', 1)[0]!),
        ),
        covers: covers?.toSorted() ?? null,
        past: modules.listPast(cached),
        concurrent: tracker.concurrent,
        nodeTest: tracker.nodeTest,
        opened: tracker.opened,
        total: runtime.hits,
        ended: writer.now(),
        hits: tracker.hits,
        kind: 'end',
      })
      if (covers !== null) {
        countLate(runtime, covers, writer.write)
      }
    },
    exit: () => {
      ending.end()
      writer.write({ hits: runtime.hits, kind: 'exit' })
    },
    ended: false,
  }
  return ending
}
