import type { BunApi } from 'bun'

import { syncBuiltinESMExports } from 'node:module'
import threads from 'node:worker_threads'

import type { BunUnit } from '../types/bun-unit'

import { replaceMethod } from './replace-method'
import { replaceClass } from './replace-class'

/**
 * `Reflect.ownKeys` as this module loads, since a test may replace it or count
 * its calls.
 */
let { ownKeys } = Reflect

/**
 * Gives the processes and workers that the tests start the variables they would
 * have without mootant. Bun starts a process without `env` in its options, and
 * a web worker without options, with the variables that it had itself at its
 * start, which are mootant's; every other way takes `process.env` as it is by
 * then. So these two get the variables as they are when this function runs, and
 * as that hands on all of them, they are listed in a way that the tracking of
 * the variables takes for a read of each (`createEnvironmentProxy`).
 *
 * In the dry run of all files with switched files they also get a preload that
 * tells which of these load there (`installChildRecorder`), since mootant
 * switches nothing in them: workers through their options, and processes
 * through `BUN_INSPECT_PRELOAD`, whose module each process of Bun loads before
 * its main one, unless the project has a module of its own there, or Bun reads
 * a bunfig.toml with a `preload` only after the variable, as `bun run <file>`
 * does. Tests see that variable, but unlike `BUN_OPTIONS` none has a use for
 * it.
 *
 * @param bun - The object `Bun`.
 * @param unit - What the process runs.
 * @param variables - Variables of the process, those of the project by now,
 *   past their tracking.
 */
export function wrapSpawners(
  bun: BunApi,
  unit: Pick<BunUnit, 'recorder' | 'plan' | 'out'>,
  variables: NodeJS.ProcessEnv,
): void {
  let { recorder, plan, out } = unit
  let tracked = process.env
  if (recorder !== null) {
    variables['BUN_INSPECT_PRELOAD'] ??= recorder
    variables['MOOTANT_CHILD'] = JSON.stringify({ plan, out })
  }
  let inherited = { ...variables }

  /**
   * Gives the variables that a process or worker inherits.
   *
   * @returns The variables.
   */
  function inherit(): object {
    ownKeys(tracked)
    return inherited
  }

  /**
   * Adds the variables to the options of a process without any.
   *
   * @param options - Options of the call, if it has some.
   * @returns Options with variables.
   */
  function complete(options: unknown): unknown {
    let given = (options ?? {}) as { env?: unknown }
    return (given.env ?? null) === null ? { ...given, env: inherit() } : given
  }

  for (let name of ['spawn', 'spawnSync']) {
    replaceMethod(bun, name, (start, [first, second, ...rest]) =>
      Array.isArray(first) ?
        start(first, complete(second), ...rest)
      : start(complete(first), second, ...rest),
    )
  }

  /**
   * Has a class complete the options of its workers. One without an object of
   * variables gets those of the process, which Bun hands on where the tracking
   * does not see it.
   *
   * @param holder - Object with the class, under the name `Worker`.
   * @param fallback - Gives the options of a worker without any.
   */
  function replaceWorker(
    holder: object,
    fallback: () => undefined | object,
  ): void {
    replaceClass(holder, ['Worker'], (make, parameters) => {
      if (parameters.length === 0) {
        return make()
      }
      let [url, given, ...rest] = parameters
      let options = given ?? fallback()
      let { preload, env } = (options ?? {}) as {
        preload?: unknown
        env?: unknown
      }
      if (typeof (env ?? undefined) !== 'object') {
        inherit()
      }
      if (recorder !== null) {
        options = { ...options, preload: [recorder, preload ?? []].flat() }
      }
      return make(url, options, ...rest)
    })
  }

  replaceWorker(globalThis, () => ({ env: inherit() }))
  replaceWorker(threads, () => undefined)
  syncBuiltinESMExports()
}
