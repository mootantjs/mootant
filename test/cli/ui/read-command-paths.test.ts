import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import { readCommandPaths } from '../../../cli/ui/read-command-paths'
import { loadConfig } from '../../../core/config/load-config'

vi.mock(import('../../../core/config/load-config'), () => ({
  loadConfig: vi.fn<typeof loadConfig>(),
}))

describe('readCommandPaths', () => {
  beforeEach(() => {
    vi.mocked(loadConfig).mockResolvedValue({
      config: { run: { paths: ['src', 'lib/a.ts'] } },
      file: path.resolve('/repo/mootant.config.ts'),
      directory: path.resolve('/repo'),
    })
  })

  it('takes the paths of the command line from the working directory and loads no configuration', async () => {
    await expect(
      readCommandPaths(
        { paths: ['src', '../b.ts'] },
        path.resolve('/repo/app'),
      ),
    ).resolves.toStrictEqual([
      path.resolve('/repo/app/src'),
      path.resolve('/repo/b.ts'),
    ])
    expect(loadConfig).not.toHaveBeenCalled()
  })

  it('takes the paths of the configuration from its directory without paths on the command line', async () => {
    await expect(
      readCommandPaths(
        { config: 'mootant.config.ts', paths: [] },
        path.resolve('/repo/app'),
      ),
    ).resolves.toStrictEqual([
      path.resolve('/repo/src'),
      path.resolve('/repo/lib/a.ts'),
    ])
    expect(loadConfig).toHaveBeenCalledExactlyOnceWith(
      'mootant.config.ts',
      path.resolve('/repo/app'),
    )
  })

  it('covers nothing without paths on the command line or in the configuration', async () => {
    vi.mocked(loadConfig).mockResolvedValueOnce(null)

    await expect(
      readCommandPaths({ paths: [] }, path.resolve('/repo')),
    ).resolves.toStrictEqual([])

    vi.mocked(loadConfig).mockResolvedValueOnce({
      file: path.resolve('/repo/.mootantrc'),
      directory: path.resolve('/repo'),
      config: {},
    })

    await expect(
      readCommandPaths({ paths: [] }, path.resolve('/repo')),
    ).resolves.toStrictEqual([])
  })
})
