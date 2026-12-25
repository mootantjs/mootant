import { afterEach, describe, expect, it, vi } from 'vitest'

import { installChildRecorder } from '../../../../adapters/bun/preload/install-child-recorder'

/**
 * The object that the module `bun` exports.
 */
let bun = vi.hoisted(() => ({ version: '1.5.0' }))

vi.mock(import('bun'), () => ({ default: bun as never }))

vi.mock(
  import('../../../../adapters/bun/preload/install-child-recorder'),
  () => ({ installChildRecorder: vi.fn<typeof installChildRecorder>() }),
)

describe('record-child', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.clearAllMocks()
    vi.resetModules()
  })

  it('records for the unit that MOOTANT_CHILD names', async () => {
    vi.stubEnv('MOOTANT_CHILD', '{"plan":"/w/plan.json"}')
    await import('../../../../adapters/bun/preload/record-child')

    expect(vi.mocked(installChildRecorder)).toHaveBeenCalledExactlyOnceWith(
      bun,
      '{"plan":"/w/plan.json"}',
    )
  })

  it('does nothing in a process that got other variables', async () => {
    vi.stubEnv('MOOTANT_CHILD', undefined)
    await import('../../../../adapters/bun/preload/record-child')

    expect(vi.mocked(installChildRecorder)).not.toHaveBeenCalled()
  })
})
