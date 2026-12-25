import { afterEach, describe, expect, it, vi } from 'vitest'

import { readBunConfig } from '../../../../adapters/bun/preload/read-bun-config'

/**
 * The object that the module `bun` exports.
 */
let bun = vi.hoisted(() => ({ version: '1.5.0' }))

vi.mock(import('bun'), () => ({ default: bun as never }))

vi.mock(import('../../../../adapters/bun/preload/read-bun-config'), () => ({
  readBunConfig: vi.fn<typeof readBunConfig>(),
}))

describe('helper', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads the config that its argument asks for', async () => {
    let request = { optional: true, modules: [], config: '', root: '', out: '' }
    vi.spyOn(process, 'argv', 'get').mockReturnValue([
      'bun',
      'helper.ts',
      JSON.stringify(request),
    ])
    await import('../../../../adapters/bun/preload/helper')

    expect(readBunConfig).toHaveBeenCalledExactlyOnceWith(bun, request)
  })
})
