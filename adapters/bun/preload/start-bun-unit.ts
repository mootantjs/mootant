import type { BunTestApi } from 'bun:test'
import type { BunApi } from 'bun'

import type { InputTracking } from '../../shared/types/input-tracking'
import type { BunUnit } from '../types/bun-unit'

import { installMutantRuntime } from '../../../core/runtime/install-mutant-runtime'
import { watchRuntime } from '../../shared/preload/watch-runtime'
import { setProjectVariables } from './set-project-variables'
import { printReachedMarker } from './print-reached-marker'
import { trackInputs } from '../../shared/track-inputs'
import { installBunSwitch } from './install-bun-switch'
import { createBunTracker } from './create-bun-tracker'
import { createBunEnding } from './create-bun-ending'
import { createBunWriter } from './create-bun-writer'
import { trackBunReads } from './track-bun-reads'
import { wrapSpawners } from './wrap-spawners'

/**
 * Limit of mootant's own hooks: none. With the default limit Bun keeps a timer,
 * and while the timer is there Bun does not notice that nothing else runs, so a
 * test without a limit that never settles would end only with the timer.
 */
const NO_LIMIT = { timeout: 0 }

/**
 * `Reflect.get` as this module loads, since a test may replace it.
 */
let { get } = Reflect

/**
 * What Bun gives the preload.
 */
interface BunModules extends BunTestApi {
  /**
   * Loads a module of Bun or Node.
   */
  load(name: string): unknown

  /**
   * Bun's cache of modules, by key.
   */
  cache: object

  /**
   * The object `Bun`.
   */
  bun: BunApi
}

/**
 * Starts the unit of a test process of Bun, before any module of the project
 * loads: notes the time, gives the code the variables of the project
 * (`setProjectVariables`), sets the mutant runtime up, puts the switched texts
 * in the place of the originals (`installBunSwitch`), writes the `start`
 * record, starts recording what the code reads (`trackInputs`), past `node:fs`
 * too (`trackBunReads`), completes what the processes and workers of the tests
 * get (`wrapSpawners`), and registers the hooks that follow the tests
 * (`createBunTracker`) and the end of the file (`createBunEnding`). In an
 * isolated unit the first evaluation of the active mutant also leaves a mark
 * among the failures that Bun prints (`printReachedMarker`). It adds no
 * listener of uncaught errors, which would keep them from Bun in a file that
 * imports from `vitest`.
 *
 * @param modules - What Bun gives the preload.
 * @param unit - What the process runs.
 * @param loaded - Keys of the modules that Bun had loaded before the preload,
 *   such as those of a simulated browser.
 */
export function startBunUnit(
  modules: BunModules,
  unit: BunUnit,
  loaded: readonly string[],
): void {
  let time = Date.now()
  let { aroundEach, afterAll, cache, bun } = modules
  /**
   * Holds the object of the process, as a test may take the global one away.
   */
  let own = process
  setProjectVariables(own.env, unit)
  let writer = createBunWriter(unit.out)
  let runtime = installMutantRuntime()
  runtime.active = unit.mutant
  runtime.hitLimit = unit.hitLimit ?? Infinity
  let inputs: InputTracking | null = null
  let ending: ReturnType<typeof createBunEnding> | null = null

  /**
   * Tells whether the code wrote a file itself.
   *
   * @param file - Absolute path.
   * @returns False before the tracking of what it reads starts.
   */
  function owns(file: string): boolean {
    return inputs?.owns(file) === true
  }

  let switched = installBunSwitch(bun, unit, {
    load: file => {
      if (owns(file.split('?', 1)[0]!)) {
        return
      }
      let write = ending?.ended ? writer.write : writer.defer
      write({ kind: 'load', file })
    },
    read: file => {
      inputs?.read(file)
    },
    write: writer.write,
    owns,
  })
  writer.write({
    early: loaded.filter(file => switched.planned(file)),
    kind: 'start',
    time,
  })
  inputs = trackInputs(
    { directory: unit.directory, root: unit.root },
    { ignored: [] },
  )
  trackBunReads(modules, inputs, () => {
    writer.write({ kind: 'unknown' })
  })
  wrapSpawners(bun, unit, inputs.real)
  let tracker = createBunTracker(runtime, unit, {
    writes: inputs.writes,
    write: writer.write,
    now: writer.now,
  })
  if (unit.mode === 'isolated') {
    watchRuntime(runtime, ({ kind, hits }) => {
      if (kind === 'crossed') {
        writer.write({ kind, hits })
        return
      }
      tracker.reach()
      writer.write({ exitCode: own.exitCode ?? null, kind, hits })
      printReachedMarker()
    })
  }
  ending = createBunEnding({
    modules: switched,
    runtime,
    tracker,
    inputs,
    writer,
    cache,
  })
  aroundEach(tracker.around, NO_LIMIT)
  afterAll(ending.end, NO_LIMIT)
  own.on('exit', () => {
    /**
     * Bun sets the field before the event, so a test that emits one is told
     * from the end of the process.
     */
    if (get(own, '_exiting') === true) {
      ending.exit()
    }
  })
}
