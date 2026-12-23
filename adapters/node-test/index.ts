import type { NodeTestAdapterOptions } from './types/node-test-adapter-options'
import type { IsolatedAdapter } from '../../types/adapter/test-adapter'

import { startNodeTestSession } from './start-node-test-session'
import { bindOptions } from '../shared/bind-options'
import { version } from '../../package.json'

export type { NodeTestAdapterOptions } from './types/node-test-adapter-options'

/**
 * Creates the adapter that runs mutants with Node's built-in test runner, such
 * as `nodeTestAdapter({ command: 'bnt' })` in `run.runner`.
 *
 * @param options - Test command, test files, flags, variables and Node binary,
 *   when not those of the project's test scripts.
 * @returns Adapter named `node-test` with parallel units, without batch mode,
 *   and with mootant's version.
 */
export function nodeTestAdapter(
  options: NodeTestAdapterOptions = {},
): IsolatedAdapter {
  return {
    ...bindOptions(options, startNodeTestSession),
    parallelUnits: true,
    name: 'node-test',
    batch: false,
    version,
  }
}
