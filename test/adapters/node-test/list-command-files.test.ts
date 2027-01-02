import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { NodeTestCommand } from '../../../adapters/node-test/types/node-test-command'

import { listCommandFiles } from '../../../adapters/node-test/list-command-files'
import { writePackage } from '../../helpers/write-package'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Lists the files of a command.
 *
 * @param command - What differs from `node --test` without words.
 * @param version - Version of Node that runs it.
 * @returns Sorted relative paths.
 */
async function list(
  command: Partial<NodeTestCommand>,
  version: string,
): Promise<string[]> {
  let files = await listCommandFiles(
    {
      diagnostics: [],
      tool: 'node',
      flags: [],
      files: [],
      env: {},
      ...command,
    },
    { node: process.execPath, directory: root, strips: false, version, root },
  )
  return files.map(file => path.relative(root, file)).toSorted()
}

describe('listCommandFiles', () => {
  beforeEach(async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-list-')))
    await mkdir(path.join(root, 'test'))
    await Promise.all(
      ['test/a.js', '.b.test.js', 'c.test.js', 'd.spec.js', 'e.test.ts'].map(
        file => writeFile(path.join(root, file), ''),
      ),
    )
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.each<[Partial<NodeTestCommand>, string, string[]]>([
    [{ tool: 'node' }, 'v20.19.0', ['.b.test.js', 'c.test.js', 'test/a.js']],
    [{ tool: 'tsx' }, 'v20.19.0', ['.b.test.js', 'c.test.js', 'test/a.js']],
    [{ tool: 'node' }, 'v22.12.0', ['c.test.js', 'test/a.js']],
    [{ tool: 'tsx' }, 'v22.12.0', ['c.test.js', 'e.test.ts', 'test/a.js']],
    [{ files: ['@(c|d).*.js'] }, 'v22.12.0', ['c.test.js', 'd.spec.js']],
    [{ tool: 'bnt' }, 'v20.19.0', ['c.test.js', 'd.spec.js', 'e.test.ts']],
    [{ tool: 'borp' }, 'v22.12.0', ['c.test.js']],
    [{ files: ['*.spec.js'], tool: 'borp' }, 'v20.19.0', ['d.spec.js']],
  ])('lists the files of %j on Node %s', async (command, version, files) => {
    await expect(list(command, version)).resolves.toStrictEqual(files)
  })

  it('lists what the version of borp runs when the command names no files', async () => {
    let borp = path.join(root, 'node_modules/borp')
    await writePackage(borp, { version: '1.0.1' })

    await expect(list({ tool: 'borp' }, 'v22.12.0')).resolves.toStrictEqual([
      'c.test.js',
      'e.test.ts',
    ])

    await writePackage(borp, { version: '0.21.0' })

    await expect(list({ tool: 'borp' }, 'v22.12.0')).rejects.toThrow(
      'mootant cannot tell whether e.test.ts is compiled for it.',
    )
    await expect(
      list({ files: ['*.test.ts'], tool: 'borp' }, 'v22.12.0'),
    ).resolves.toStrictEqual(['e.test.ts'])
  })

  it('stops for a glob on Node 20', async () => {
    await expect(list({ files: ['*.js'] }, 'v20.19.0')).rejects.toThrow(
      'Node v20.19.0 takes no globs',
    )
  })
})
