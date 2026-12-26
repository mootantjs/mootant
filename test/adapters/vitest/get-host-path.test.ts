import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { getHostPath } from '../../../adapters/vitest/get-host-path'

describe('getHostPath', () => {
  it('finds the source module next to the adapter', () => {
    expect(getHostPath()).toBe(
      path.resolve(import.meta.dirname, '../../../adapters/vitest/host.ts'),
    )
  })

  it('prefers the built module', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-dist-'))
    await writeFile(path.join(directory, 'host.js'), '')

    expect(getHostPath(directory)).toBe(path.join(directory, 'host.js'))

    await rm(directory, { recursive: true })
  })
})
