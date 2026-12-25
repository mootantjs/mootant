import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

import { startBunUnit } from '../../../../adapters/bun/preload/start-bun-unit'

/**
 * What the modules of Bun export.
 */
let {
  expect: matchers,
  aroundEach,
  afterAll,
  bun,
} = vi.hoisted(() => ({
  bun: { version: '1.5.0' },
  aroundEach: () => {},
  expect: () => ({}),
  afterAll: () => {},
}))

vi.mock(import('bun'), () => ({ default: bun as never }))

vi.mock(import('bun:test'), () => ({ expect: matchers, aroundEach, afterAll }))

vi.mock(import('node:worker_threads'), () => ({ isMainThread: true }) as never)

vi.mock(import('../../../../adapters/bun/preload/start-bun-unit'), () => ({
  startBunUnit: vi.fn<typeof startBunUnit>(),
}))

describe('preload', () => {
  afterEach(() => {
    delete process.env['MOOTANT_UNIT']
    vi.clearAllMocks()
    vi.resetModules()
  })

  it('does nothing in a process without a unit', async () => {
    await import('../../../../adapters/bun/preload/preload')

    expect(vi.mocked(startBunUnit)).not.toHaveBeenCalled()
  })

  it('starts the unit with what Bun gives', async () => {
    process.env['MOOTANT_UNIT'] = '{"mode":"dry"}'
    await import('../../../../adapters/bun/preload/preload')
    let [[modules, unit, loaded]] = vi.mocked(startBunUnit).mock.calls as [
      Parameters<typeof startBunUnit>,
    ]

    expect(modules).toStrictEqual({
      cache: createRequire(import.meta.url).cache,
      load: expect.any(Function) as unknown,
      expect: matchers,
      aroundEach,
      afterAll,
      bun,
    })
    expect(unit).toStrictEqual({ mode: 'dry' })
    expect(loaded).toStrictEqual(Object.keys(modules.cache))
    expect(modules.load('node:path')).toBe(path)
    expect(process.env['MOOTANT_UNIT']).toBeUndefined()
  })
})
