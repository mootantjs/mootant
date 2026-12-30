import type { IsolatedAdapter } from '../../types/adapter/test-adapter'
import type { JestAdapterOptions } from './types/jest-adapter-options'

import { startJestSession } from './start-jest-session'
import { bindOptions } from '../shared/bind-options'
import { version } from '../../package.json'

export type { JestAdapterOptions } from './types/jest-adapter-options'

/**
 * Creates the adapter that runs mutants with the project's Jest 29.7 or later,
 * such as `jestAdapter({ command: 'jest --config jest.unit.js' })` in
 * `run.runner`. It has parallel units only with `freshWorkers`: without it the
 * units of a test file run as one chain on a warm worker, where what one mutant
 * leaves may sway the verdict of a later one, and the check at the end of the
 * chain takes back the facts of its warm units when the file fails only on warm
 * state.
 *
 * @param options - Test command, when not the one of the test scripts, extra
 *   environment variables, and whether every unit gets a new worker.
 * @returns Adapter named `jest` without batch mode and with mootant's version.
 */
export function jestAdapter(options: JestAdapterOptions = {}): IsolatedAdapter {
  return {
    ...bindOptions(options, startJestSession),
    ...(options.freshWorkers === true && { parallelUnits: true }),
    name: 'jest',
    batch: false,
    version,
  }
}
