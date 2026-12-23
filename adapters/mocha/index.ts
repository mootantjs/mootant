import type { MochaAdapterOptions } from './types/mocha-adapter-options'
import type { IsolatedAdapter } from '../../types/adapter/test-adapter'

import { startMochaSession } from './start-mocha-session'
import { bindOptions } from '../shared/bind-options'
import { version } from '../../package.json'

export type { MochaAdapterOptions } from './types/mocha-adapter-options'

/**
 * Creates the adapter that runs mutants with the project's Mocha 10 or later,
 * such as `mochaAdapter({ command: 'mocha --require ts-node/register' })` in
 * `run.runner`.
 *
 * @param options - Test command and extra environment variables, when not those
 *   of the project's test scripts.
 * @returns Adapter named `mocha` with parallel units, without batch mode, and
 *   with mootant's version.
 */
export function mochaAdapter(
  options: MochaAdapterOptions = {},
): IsolatedAdapter {
  return {
    ...bindOptions(options, startMochaSession),
    parallelUnits: true,
    name: 'mocha',
    batch: false,
    version,
  }
}
