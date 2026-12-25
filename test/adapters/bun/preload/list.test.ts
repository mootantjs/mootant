import { afterEach, describe, expect, it, vi } from 'vitest'

import { installLister } from '../../../../adapters/bun/preload/install-lister'

/**
 * The object that the module `bun` exports.
 */
let bun = vi.hoisted(() => ({ version: '1.5.0' }))

vi.mock(import('bun'), () => ({ default: bun as never }))

vi.mock(import('../../../../adapters/bun/preload/install-lister'), () => ({
  installLister: vi.fn<typeof installLister>(),
}))

describe('list', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('writes the test files to the file that MOOTANT_LIST names', async () => {
    vi.stubEnv('MOOTANT_LIST', '/w/files.jsonl')
    await import('../../../../adapters/bun/preload/list')

    expect(installLister).toHaveBeenCalledExactlyOnceWith(bun, '/w/files.jsonl')
  })
})
