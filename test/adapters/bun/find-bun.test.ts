import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findBun } from '../../../adapters/bun/find-bun'

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Creates empty files in the directory, with their folders.
 *
 * @param files - Paths relative to the directory.
 */
async function createFiles(files: string[]): Promise<void> {
  await Promise.all(
    files.map(async file => {
      let target = path.join(directory, file)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, '')
    }),
  )
}

describe('findBun', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-bun-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('takes the binary of the closest folder up to that of the lockfile', async () => {
    await createFiles([
      'node_modules/.bin/bun',
      'work/bun.lock',
      'work/node_modules/.bin/bun',
      'work/app/node_modules/.bin/bun',
      'work/app/package.json',
      'work/lib/package.json',
      'path/bun',
    ])
    let environment = { PATH: path.join(directory, 'path') }

    expect(
      ['work/app', 'work/lib', 'work'].map(root =>
        path.relative(
          directory,
          findBun(path.join(directory, root), environment, 'bun'),
        ),
      ),
    ).toStrictEqual([
      path.join('work', 'app', 'node_modules', '.bin', 'bun'),
      path.join('work', 'node_modules', '.bin', 'bun'),
      path.join('work', 'node_modules', '.bin', 'bun'),
    ])
  })

  it('takes the first binary of PATH without one in the project, from the root for a relative entry', async () => {
    await createFiles([
      'app/bun.lock',
      'app/tools/bun',
      'folder/bun/file',
      'file',
      'node_modules/.bin/bun',
      'path/bun',
    ])
    let root = path.join(directory, 'app')
    let entries = ['folder', 'file', 'missing', 'path'].map(name =>
      path.join(directory, name),
    )

    expect(findBun(root, { PATH: entries.join(path.delimiter) }, 'bun')).toBe(
      path.join(directory, 'path', 'bun'),
    )
    expect(
      findBun(
        root,
        { PATH: ['', 'tools', ...entries].join(path.delimiter) },
        'bun',
      ),
    ).toBe(path.join(root, 'tools', 'bun'))
  })

  it.each<[Record<string, string>, string]>([
    [{ PATH: 'first' }, 'first'],
    [{ Path: 'second' }, 'second'],
    [{ Path: 'second', PATH: 'first' }, 'first'],
  ])('takes bun.exe on Windows from the first of %j', async (names, folder) => {
    await createFiles([
      'node_modules/.bin/bun',
      'second/bun.exe',
      'first/bun.exe',
      'bun.lock',
    ])
    let platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      expect(findBun(directory, names, 'bun')).toBe(
        path.join(directory, folder, 'bun.exe'),
      )
      expect(() => findBun(path.join(directory, 'other'), {}, 'bun')).toThrow(
        'mootant finds no bun in ',
      )
      await createFiles(['npm/node_modules/bun/bin/bun.exe'])
      expect(
        findBun(
          directory,
          { PATH: [path.join(directory, 'npm'), 'first'].join(path.delimiter) },
          'bun',
        ),
      ).toBe(
        path.join(directory, 'npm', 'node_modules', 'bun', 'bin', 'bun.exe'),
      )
      await createFiles(['node_modules/bun/bin/bun.exe', 'tools/bun.exe'])
      expect(findBun(directory, names, 'bun')).toBe(
        path.join(directory, 'node_modules', 'bun', 'bin', 'bun.exe'),
      )
      expect(
        ['node_modules/.bin/bun', 'tools/bun', 'npm/bun'].map(written =>
          path.relative(
            directory,
            findBun(directory, names, path.join(directory, written)),
          ),
        ),
      ).toStrictEqual([
        path.join('node_modules', 'bun', 'bin', 'bun.exe'),
        path.join('tools', 'bun.exe'),
        path.join('npm', 'node_modules', 'bun', 'bin', 'bun.exe'),
      ])
      expect(() =>
        findBun(directory, names, path.join(directory, 'gone', 'x', 'bun')),
      ).toThrow('but there is no such file')
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }
  })

  it.each(['tools/bun', 'tools/bun.exe'])(
    'takes the file that the command names: %s',
    async name => {
      await createFiles(['node_modules/.bin/bun', 'tools/bun', 'tools/bun.exe'])
      let binary = path.join(directory, name)

      expect(findBun(directory, {}, binary)).toBe(binary)
      expect(findBun('/missing', {}, binary)).toBe(binary)
    },
  )

  it.each(['tools/bun', 'node_modules/bun/bin/bun.exe'])(
    'says that %s, which the command names, is missing, though there is another one',
    async name => {
      await createFiles(['node_modules/.bin/bun', 'path/bun', 'tools/bun/file'])
      let binary = path.join(directory, name)

      expect(() => findBun(directory, { PATH: 'path' }, binary)).toThrow(
        new Error(
          `The test command runs ${binary}, but there is no such file; install Bun there, or set the bun adapter's command option to bun test.`,
        ),
      )
    },
  )

  it('says how to get one when there is none', () => {
    expect(() => findBun(directory, {}, 'bun')).toThrow(
      new Error(
        `mootant finds no bun in node_modules/.bin of ${directory} or in the PATH; install Bun, add its folder to the PATH or add the bun package.`,
      ),
    )
  })
})
