import { aroundEach, afterAll, expect } from 'bun:test'
import { isMainThread } from 'node:worker_threads'
import { createRequire } from 'node:module'
import bun from 'bun'

import type { BunUnit } from '../types/bun-unit'

import { readUnit } from '../../shared/preload/read-unit'
import { startBunUnit } from './start-bun-unit'

/**
 * First preload of mootant's processes of `bun test`. It reads the unit, for
 * which a spare process waits here (`readUnit`), and starts it
 * (`startBunUnit`). In a process without a unit, as in a whole run of the
 * project's tests, it does nothing.
 */
let { cache } = createRequire(import.meta.url)
let loaded = Object.keys(cache)
let unit = readUnit(process, isMainThread) as BunUnit | null
if (unit !== null) {
  /**
   * `require` of a module of Bun would leave the first CommonJS module of the
   * project without the id `.` and the parent `null` that Bun gives it.
   */
  let load = process.getBuiltinModule.bind(process)
  startBunUnit({ aroundEach, afterAll, expect, cache, load, bun }, unit, loaded)
}
