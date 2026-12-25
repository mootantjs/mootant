import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listUpperFolders } from '../../../adapters/bun/list-upper-folders'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('listUpperFolders', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-upper-'))
    await mkdir(path.join(directory, 'packages', 'a'), { recursive: true })
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('lists the folders from the root up to the one with the lockfile', async () => {
    await writeFile(path.join(directory, 'bun.lock'), '{}')

    expect(
      listUpperFolders(path.join(directory, 'packages', 'a')),
    ).toStrictEqual([
      path.join(directory, 'packages', 'a'),
      path.join(directory, 'packages'),
      directory,
    ])
  })

  it('lists only a root that holds the lockfile, or one without any', async () => {
    expect(listUpperFolders(directory)).toStrictEqual([directory])

    await writeFile(path.join(directory, 'yarn.lock'), '')

    expect(listUpperFolders(directory)).toStrictEqual([directory])
  })
})
