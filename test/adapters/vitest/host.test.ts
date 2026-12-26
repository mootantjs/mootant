import { describe, expect, it, vi } from 'vitest'

import { serveVitestHost } from '../../../adapters/vitest/serve-vitest-host'

vi.mock(import('../../../adapters/vitest/serve-vitest-host'), () => ({
  serveVitestHost: vi.fn<() => void>(),
}))

describe('host', () => {
  it('serves a session as it is loaded', async () => {
    await import('../../../adapters/vitest/host')

    expect(serveVitestHost).toHaveBeenCalledExactlyOnceWith()
  })
})
