import { writeFile, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { hashProjectTree } from '../../../core/cache/hash-project-tree'
import { staysInRoot } from '../../../core/cache/stays-in-root'

/**
 * Temporary folder of the current test, with the project in `project` and a
 * folder outside it in `shared`.
 */
let directory = ''

/**
 * Root of the project of the current test.
 */
let root = ''

/**
 * Asks about the project as it is now.
 *
 * @param searched - Paths the test runner looks at, relative to the root.
 * @param from - Root as the run writes it.
 * @returns What `staysInRoot` gives.
 */
async function ask(searched: string[], from = root): Promise<boolean> {
  let tree = await hashProjectTree(from, [])
  return staysInRoot(
    searched.map(file => path.resolve(root, file)),
    tree!,
    from,
  )
}

describe('staysInRoot', () => {
  beforeEach(async () => {
    directory = realpathSync(
      await mkdtemp(path.join(tmpdir(), 'mootant-stays-')),
    )
    root = path.join(directory, 'project')
    await mkdir(path.join(root, 'test'), { recursive: true })
    await mkdir(path.join(directory, 'shared'))
    await writeFile(path.join(directory, 'shared/a.js'), '')
    await writeFile(path.join(root, 'test/a.js'), '')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each<[boolean, string[]]>([
    [true, ['test/a.js', 'test/later', '.', '..data/a.js']],
    [false, ['test/a.js', 'packages/a/node_modules/b/test']],
    [false, ['test/a.js', '../shared']],
    [false, ['.mootant/a.js']],
    [false, ['../project-2/a.js']],
    [false, ['../later/a.js']],
    [false, ['..']],
    [true, []],
  ])('gives %s when the runner looks at %j', async (stays, searched) => {
    await expect(ask(searched)).resolves.toBe(stays)
  })

  it.each<[boolean, string, string]>([
    [false, 'a folder outside', '../../shared'],
    [false, 'nothing outside', '../../later'],
    [true, 'a file outside', '../../shared/a.js'],
    [true, 'a folder of the project', '.'],
    [true, 'nothing in the project', 'later'],
    [true, 'a file of the project', 'a.js'],
    [true, 'itself', 'link'],
  ])('gives %s when a link leads to %s', async (stays, _, target) => {
    await symlink(target, path.join(root, 'test/link'))

    await expect(ask(['test/a.js'])).resolves.toBe(stays)
  })

  it('leaves out a link named node_modules, but not another link that leads through it', async () => {
    await symlink('../shared', path.join(root, 'node_modules'))

    await expect(ask(['test/a.js'])).resolves.toBe(true)

    await symlink('../node_modules', path.join(root, 'test/link'))

    await expect(ask(['test/a.js'])).resolves.toBe(false)
  })

  it('takes the root as it is written and its real path for the same', async () => {
    let link = path.join(directory, 'link')
    await symlink('project', link)
    await symlink(path.join(root, 'test'), path.join(root, 'absolute'))

    await expect(ask(['test/a.js'], link)).resolves.toBe(true)
    await expect(ask([path.join(link, 'test')], link)).resolves.toBe(true)
    await expect(ask(['../shared'], link)).resolves.toBe(false)
  })

  it('gives false when a link leads to a folder of the project past a link outside, which can lead elsewhere later', async () => {
    await symlink('project', path.join(directory, 'link'))
    await symlink('../../link/test', path.join(root, 'test/back'))

    await expect(ask(['test/a.js'])).resolves.toBe(false)
  })
})
