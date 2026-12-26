import type { VitestAdapterOptions } from './types/vitest-adapter-options'
import type { BatchAdapter } from '../../types/adapter/test-adapter'

import { startVitestHost } from './start-vitest-host'
import { bindOptions } from '../shared/bind-options'
import { version } from '../../package.json'

export type { VitestAdapterOptions } from './types/vitest-adapter-options'

/**
 * Creates the adapter that runs mutants with the project's Vitest 5, such as
 * `vitestAdapter({ config: 'vitest.unit.config.ts' })` in `run.runner`. Every
 * session runs Vitest in a process of its own, as a run of its command line
 * does, so nothing of the project is loaded in the calling process, and its
 * environment variables stay as they are.
 *
 * @param options - Vitest configuration file, when not the one Vitest finds.
 * @returns Adapter named `vitest` with batch mode, parallel units and mootant's
 *   version.
 */
export function vitestAdapter(
  options: VitestAdapterOptions = {},
): BatchAdapter {
  return {
    ...bindOptions(options, startVitestHost),
    parallelUnits: true,
    name: 'vitest',
    batch: true,
    version,
  }
}
