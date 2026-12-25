import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

import { walkDirectories } from '../../../adapters/shared/walk-directories'

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Lists the directories of the current test's folder `root`.
 *
 * @param options - What the listing enters, when not only plain directories.
 * @returns Their paths from the folder, sorted.
 */
function walk(
  options: Partial<Parameters<typeof walkDirectories>[2]> = {},
): string[] {
  let root = path.join(directory, 'root')
  return walkDirectories(root, fs, { hidden: false, follow: false, ...options })
    .map(found => path.relative(root, found))
    .toSorted()
}

describe('walkDirectories', () => {
  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-walk-')),
    )
    await mkdir(path.join(directory, 'other/deep'), { recursive: true })
    await mkdir(path.join(directory, 'root/a/b'), { recursive: true })
    await mkdir(path.join(directory, 'root/.git/hooks'), { recursive: true })
    await mkdir(path.join(directory, 'root/node_modules/x'), {
      recursive: true,
    })
    await writeFile(path.join(directory, 'root/a/file.txt'), '')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('lists every directory, without those inside node_modules or with a dot', () => {
    expect(walk()).toStrictEqual(['', 'a', 'a/b', 'node_modules'])
  })

  it.each([
    [0, ['']],
    [1, ['', 'a', 'node_modules']],
    [2, ['', 'a', 'a/b', 'node_modules']],
  ])('goes down no more than %d levels when asked to', (depth, expected) => {
    expect(walk({ depth })).toStrictEqual(expected)
  })

  it('enters directories with a dot when asked to', () => {
    expect(walk({ hidden: true })).toStrictEqual([
      '',
      '.git',
      '.git/hooks',
      'a',
      'a/b',
      'node_modules',
    ])
  })

  it('enters a link to a directory only when it follows links, and each link once', async () => {
    await symlink(
      path.join(directory, 'other'),
      path.join(directory, 'root/link'),
    )
    await symlink(
      path.join(directory, 'root'),
      path.join(directory, 'root/loop'),
    )
    await symlink(
      path.join(directory, 'gone'),
      path.join(directory, 'root/lost'),
    )
    await symlink(
      path.join(directory, 'root/a/file.txt'),
      path.join(directory, 'root/file'),
    )

    expect(walk()).toStrictEqual(['', 'a', 'a/b', 'node_modules'])
    expect(walk({ follow: true })).toStrictEqual([
      '',
      'a',
      'a/b',
      'link',
      'link/deep',
      'loop',
      'loop/a',
      'loop/a/b',
      'loop/link',
      'loop/loop',
      'loop/node_modules',
      'node_modules',
    ])
  })

  it('lists what lies in a directory by its own path and behind every link to it', async () => {
    await symlink('a', path.join(directory, 'root/0'))
    await symlink('a', path.join(directory, 'root/z'))

    expect(walk({ follow: true })).toStrictEqual([
      '',
      '0',
      '0/b',
      'a',
      'a/b',
      'node_modules',
      'z',
      'z/b',
    ])
  })

  it('asks for no real path where no link leads to a directory', async () => {
    await symlink('a/file.txt', path.join(directory, 'root/file'))
    let realpathSync = vi.fn()

    walkDirectories(
      path.join(directory, 'root'),
      { ...fs, realpathSync: realpathSync as never },
      { hidden: false, follow: true },
    )

    expect(realpathSync).not.toHaveBeenCalled()
  })

  it('enters each link once where every directory has two links to the next', async () => {
    let names = Array.from({ length: 16 }, (_, level) => `level-${level}`)
    await Promise.all(
      names.map(async (name, level) => {
        let folder = path.join(directory, 'other', name)
        await mkdir(folder)
        await symlink(`../level-${level + 1}`, path.join(folder, 'left'))
        await symlink(`../level-${level + 1}`, path.join(folder, 'right'))
      }),
    )
    await symlink('../other/level-0', path.join(directory, 'root/link'))
    let found = walk({ follow: true })

    expect(found).toHaveLength(63)
    expect(found).toContain('link/right/left')
    expect(found).not.toContain('link/right/left/left')
  })

  it.each(['missing', 'root/a/file.txt'])(
    'gives only the path itself for %s, which is no directory',
    name => {
      let file = path.join(directory, name)

      expect(
        walkDirectories(file, fs, { hidden: true, follow: true }),
      ).toStrictEqual([file])
    },
  )
})
