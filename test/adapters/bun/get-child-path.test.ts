import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { getChildPath } from '../../../adapters/bun/get-child-path'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('getChildPath', () => {
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('finds the source next to the adapter', () => {
    expect(getChildPath('helper')).toBe(
      path.resolve(
        import.meta.dirname,
        '../../../adapters/bun/preload/helper.ts',
      ),
    )
  })

  it('prefers the built module', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-dist-'))
    await mkdir(path.join(directory, 'preload'))
    await writeFile(path.join(directory, 'preload', 'list.js'), '')

    expect(getChildPath('list', directory)).toBe(
      path.join(directory, 'preload', 'list.js'),
    )
  })
})
