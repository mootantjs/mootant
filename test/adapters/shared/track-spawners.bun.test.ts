import { afterEach, describe, expect, it, vi } from 'vitest'
import childProcess from 'node:child_process'
import { promisify } from 'node:util'

import { trackSpawners } from '../../../adapters/shared/track-spawners'
import { hideOuterSlots } from '../../helpers/hide-outer-slots'

/**
 * Promisified functions made before the tracking is installed, which leave the
 * mark that Bun gives both functions itself.
 */
let marked = [
  Reflect.apply(promisify, undefined, [childProcess.execFile]) as object,
  Reflect.apply(promisify, undefined, [childProcess.exec]) as object,
]

describe('trackSpawners', () => {
  hideOuterSlots()

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("takes Bun's own promisified execFile and exec for nothing made early", () => {
    vi.spyOn(process, 'versions', 'get').mockReturnValue({
      ...process.versions,
      bun: '1.5.0',
    })

    expect(
      marked.map(form => Reflect.get(form, promisify.custom) === form),
    ).toStrictEqual([true, true])
    expect(trackSpawners(process.env, null)).toBe(false)
  })
})
