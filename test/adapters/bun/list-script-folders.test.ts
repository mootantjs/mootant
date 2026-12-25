import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listScriptFolders } from '../../../adapters/bun/list-script-folders'
import { writePackage } from '../../helpers/write-package'

/**
 * Temporary project of the current test.
 */
let root = ''

describe('listScriptFolders', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-folders-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists the folders at every depth whose test scripts call bun test, sorted', async () => {
    let scripts = {
      'packages/b/nested': { 'test:unit': 'tsc && bun test' },
      'packages/node': { test: 'node --test' },
      'packages/build': { build: 'bun test' },
      'packages/b': { test: 'bun test src' },
      'packages/a': { test: 'bun test' },
      '': { test: 'bun test' },
    }
    await Promise.all(
      Object.entries(scripts).map(([folder, commands]) =>
        writePackage(path.join(root, folder), { scripts: commands }),
      ),
    )

    await expect(listScriptFolders(root)).resolves.toStrictEqual([
      'packages/a',
      'packages/b',
      'packages/b/nested',
    ])
  })

  it('does not look into node_modules and hidden folders', async () => {
    await Promise.all(
      ['node_modules/a', '.cache/a', 'packages/node_modules/a'].map(folder =>
        writePackage(path.join(root, folder), {
          scripts: { test: 'bun test' },
        }),
      ),
    )

    await expect(listScriptFolders(root)).resolves.toStrictEqual([])
  })

  it('finds nothing below a root that cannot be read', async () => {
    await expect(
      listScriptFolders(path.join(root, 'missing')),
    ).resolves.toStrictEqual([])
  })
})
