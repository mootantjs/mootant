import { writeFileSync } from 'node:fs'
import path from 'node:path'

import type { BunSessionStart } from './types/bun-session-start'
import type { BunRuntime } from './types/bun-runtime'
import type { BunFlags } from './types/bun-flags'

import { createBunConfigs } from './create-bun-configs'
import { LAST_PLUGIN_KEY } from './last-plugin-key'
import { getChildPath } from './get-child-path'
import { askHelper } from './ask-helper'

/**
 * Text of the module that stands after each preload of the project. It has
 * mootant's preload put its last plugin behind the plugins registered so far.
 */
const LAST_MODULE = `globalThis[Symbol.for('${LAST_PLUGIN_KEY}')]?.()\n`

/**
 * Learns what the session needs of the project's Bun (`askHelper`) and writes
 * its two configs (`createBunConfigs`). In that of the test processes mootant's
 * preload comes first, so that it sees every module of the project load, and
 * after each preload of the project comes a module of mootant's own, each a
 * file by itself, as Bun runs a module once. So a plugin that one preload
 * registers has its turn before mootant's last one while the next preload
 * loads.
 *
 * @param start - What the start of the session has so far.
 * @param bun - Path of the binary, or of a shim.
 * @param flags - What the test command names, as `askHelper` takes it.
 * @returns The Bun, the configs and the project's preloads.
 * @throws {Error} When the binary does not answer, is too old, or cannot read
 *   the config.
 * @throws The reason of the context's signal once it aborted.
 */
export async function prepareBun(
  start: BunSessionStart,
  bun: string,
  flags: Pick<BunFlags, 'preloads' | 'before' | 'config' | 'after'>,
): Promise<BunRuntime> {
  let { directory, context } = start
  let { runtime, config } = await askHelper(start, bun, flags)
  let around = config.preloads.flatMap((name, index) => {
    let last = path.join(directory, `last-${index}.js`)
    writeFileSync(last, LAST_MODULE)
    return [name, last]
  })
  let { unit, list } = createBunConfigs(
    config.config,
    [getChildPath('preload'), ...around],
    getChildPath('list'),
  )
  let unitConfig = path.join(directory, 'unit.json')
  let listConfig = path.join(directory, 'list.json')
  writeFileSync(unitConfig, JSON.stringify(unit))
  writeFileSync(listConfig, JSON.stringify(list))
  return {
    setup: config.files.flatMap(file =>
      file !== null && path.isAbsolute(file) ? [file] : [],
    ),
    config: path.resolve(context.root, flags.config ?? 'bunfig.toml'),
    macros: typeof config.config['macros'] === 'object',
    revision: runtime.revision,
    preloads: config.preloads,
    version: runtime.version,
    binary: runtime.binary,
    unitConfig,
    listConfig,
  }
}
