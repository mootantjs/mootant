import { types } from 'node:util'

import type { TestAdapter } from '../../types/adapter/test-adapter'

import { createDigest } from './create-digest'
import { isPlainData } from './is-plain-data'
import { listLeaves } from './list-leaves'

/**
 * Asks an adapter what a session started now would run with
 * (`TestAdapter.getSessionSettings`) and keeps only a hash of the answer, which
 * may hold secrets, such as the value of a variable. An error that the call
 * throws never ends the run, as a saved dry run only ever makes a run faster.
 *
 * @param adapter - Adapter, started or not.
 * @returns SHA-256 in hex, or null when the adapter cannot tell: it has no
 *   `getSessionSettings`, or that throws or gives something other than plain
 *   data (`isPlainData`).
 */
export function hashAdapterSettings(adapter: TestAdapter): string | null {
  try {
    let settings = adapter.getSessionSettings?.()
    if (isPlainData(settings)) {
      return createDigest(settings)
    }
    /**
     * The promise of an async method, also of an adapter that this one wraps,
     * may reject, and a rejection that nobody handles ends the process.
     */
    let promises = listLeaves(settings).filter(leaf => types.isPromise(leaf))
    for (let promise of promises) {
      void promise.catch(() => {})
    }
    return null
  } catch {
    return null
  }
}
