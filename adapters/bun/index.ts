import type { IsolatedAdapter } from '../../types/adapter/test-adapter'
import type { BunAdapterOptions } from './types/bun-adapter-options'

import { startBunSession } from './start-bun-session'
import { bindOptions } from '../shared/bind-options'
import { version } from '../../package.json'

export type { BunAdapterOptions } from './types/bun-adapter-options'

/**
 * Creates the adapter that runs mutants with `bun test`, such as `bunAdapter({
 * command: 'bun test src' })` in `run.runner`.
 *
 * @param options - Test command and variables, when not those of the project's
 *   test scripts.
 * @returns Adapter named `bun` with parallel units, without batch mode, and
 *   with mootant's version.
 */
export function bunAdapter(options: BunAdapterOptions = {}): IsolatedAdapter {
  return {
    ...bindOptions(options, startBunSession),
    parallelUnits: true,
    batch: false,
    name: 'bun',
    version,
  }
}
