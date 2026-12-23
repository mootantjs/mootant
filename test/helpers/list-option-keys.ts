import type { TestAdapter } from '../../types/adapter/test-adapter'

import { hashAdapterSettings } from '../../core/cache/hash-adapter-settings'
import { getDrySnapshotKey } from '../../core/cache/get-dry-snapshot-key'
import { TEST_LIMITS } from './create-test-run'

/**
 * Lists the keys that the saved dry runs of a built-in adapter get
 * (`getDrySnapshotKey`) with different options and everything else the same:
 * without options, with every option, and with one option after another set to
 * another value. The types make a test name every option the adapter has.
 *
 * @param createAdapter - Factory of the adapter.
 * @param options - A value of every option.
 * @param others - Another value of every option.
 * @returns The keys, in that order.
 */
export function listOptionKeys<Options extends object>(
  createAdapter: (options?: Options) => TestAdapter,
  options: Required<Options>,
  others: Required<Options>,
): string[] {
  let changed = Object.entries(others).map(([name, value]): Options => ({
    ...options,
    [name]: value,
  }))
  return [undefined, options, ...changed].map(given => {
    let adapter = createAdapter(given)
    let settings = hashAdapterSettings(adapter)
    if (settings === null) {
      throw new Error(`The ${adapter.name} adapter cannot tell its options.`)
    }
    return getDrySnapshotKey({
      setup: { preset: 'recommended', settings: {}, mutators: [], file: null },
      context: { parallelUnits: false, concurrency: null },
      limits: TEST_LIMITS,
      switched: [],
      related: [],
      root: '/p',
      settings,
      adapter,
    })
  })
}
