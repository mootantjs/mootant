import { writeFile, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findGlobFiles } from '../../../adapters/node-test/find-glob-files'

/**
 * Temporary folder of the current test, with the project in `project`.
 */
let directory = ''

/**
 * Finds the files of a command.
 *
 * @param words - Its words after the flags.
 * @param place - What differs from the Node of this process, taken as Node 24
 *   without type stripping.
 * @returns Sorted paths relative to the project.
 */
async function find(
  words: string[],
  place: Partial<Parameters<typeof findGlobFiles>[1]> = {},
): Promise<string[]> {
  let root = path.join(directory, 'project')
  let files = await findGlobFiles(words, {
    node: process.execPath,
    version: 'v24.22.3',
    strips: false,
    tool: 'node',
    directory,
    root,
    ...place,
  })
  return files.map(file => path.relative(root, file)).toSorted()
}

/**
 * Creates empty files of the project.
 *
 * @param files - Paths relative to the project.
 */
async function createFiles(files: string[]): Promise<void> {
  await Promise.all(
    files.map(async file => {
      let absolute = path.join(directory, 'project', file)
      await mkdir(path.dirname(absolute), { recursive: true })
      await writeFile(absolute, '')
    }),
  )
}

/**
 * Makes a stand-in for a Node that ends `--test` with an exit code and runs the
 * running Node for anything else, a shell script.
 *
 * @param code - Exit code.
 * @returns Absolute path of the stand-in.
 */
async function writeNode(code: number): Promise<string> {
  let node = path.join(directory, 'node')
  await writeFile(
    node,
    `#!/bin/sh\n[ "$1" = --test ] && exit ${code}\nexec "${process.execPath}" "$@"\n`,
    { mode: 0o755 },
  )
  return node
}

describe('findGlobFiles', () => {
  beforeEach(async () => {
    directory = realpathSync(
      await mkdtemp(path.join(tmpdir(), 'mootant-globs-[x]-')),
    )
    await mkdir(path.join(directory, 'project'))
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it.each<[string[], string[]]>([
    [['test/@(strong|other).js'], ['test/strong.js']],
    [['test/x{1..2}.js'], ['test/x1.js', 'test/x2.js']],
    [
      ['test/.gen/a.js', 'test/strong.js'],
      ['test/.gen/a.js', 'test/strong.js'],
    ],
    [['test/[id].js'], ['test/i.js']],
    [
      ['./test/x1.js', 'test/x*.js', ''],
      ['test/x1.js', 'test/x2.js'],
    ],
    [['test/missing.js', 'test/x1.js'], ['test/x1.js']],
    [['**/x1.js'], ['test/x1.js']],
    [[''], []],
  ])(
    'reads the words %j as globs, in another Node too',
    async (words, found) => {
      vi.stubEnv('NODE_OPTIONS', '--require ./missing.cjs')
      await createFiles([
        'test/node_modules/x/x1.js',
        'test/strong.js',
        'test/x1.js',
        'test/x2.js',
        'test/.gen/a.js',
        'test/[id].js',
        'test/i.js',
      ])

      await expect(find(words)).resolves.toStrictEqual(found)
      await expect(
        find(words, { node: await writeNode(1) }),
      ).resolves.toStrictEqual(found)
    },
  )

  it.each<['node' | 'tsx', boolean, string[]]>([
    ['node', false, ['test/a.js', 'x.test.js']],
    ['node', true, ['test/a.js', 'test/b.ts', 'x.test.js', 'y.test.ts']],
    ['tsx', false, ['test/a.js', 'test/b.ts', 'x.test.js', 'y.test.ts']],
  ])(
    'finds the default files of %s without words, with types stripped: %j',
    async (tool, strips, found) => {
      await createFiles([
        'test/a.js',
        'test/b.ts',
        'x.test.js',
        'y.test.ts',
        'z.spec.js',
        'src/c.js',
      ])

      await expect(find([], { strips, tool })).resolves.toStrictEqual(found)
    },
  )

  it('searches a folder that a word names where Node does so, with the default globs of Node', async () => {
    await createFiles(['test/a.js', 'test/b.test.js', 'test/sub/c.test.ts'])
    let node = await writeNode(0)

    await expect(find(['test/'], { tool: 'tsx', node })).resolves.toStrictEqual(
      ['test/b.test.js'],
    )
    await expect(
      find(['test', 'test/a.js'], { strips: true, node }),
    ).resolves.toStrictEqual([
      'test/a.js',
      'test/b.test.js',
      'test/sub/c.test.ts',
    ])
  })

  it('asks a Node that is named by a relative path from where mootant runs', async () => {
    await createFiles(['test/index.js', 'test/b.test.js'])
    let relative = path.relative(process.cwd(), await writeNode(0))
    let node = `test/../${relative}`

    await expect(find(['test'], { node })).resolves.toStrictEqual([
      'test/b.test.js',
    ])
  })

  it('runs a folder as a module where Node does so, and stops for one without a module', async () => {
    await createFiles(['test/index.js', 'test/b.test.js', 'spec/a.js'])
    let node = await writeNode(1)

    await expect(find(['test'], { node })).resolves.toStrictEqual([
      'test/index.js',
    ])
    await expect(find(['s*'], { node })).rejects.toThrow(
      'The test command makes Node v24.22.3 run spec, which is no file and in which mootant finds no module; name only files in it or set nodeTestAdapter({ files }).',
    )
  })

  it('asks the running Node whether it searches a folder', async () => {
    await createFiles(['test/index.js', 'test/b.test.js'])
    let [major, minor] = process.versions.node.split('.').map(Number)
    let searches = major! > 26 || (major === 26 && minor! >= 8)

    await expect(find(['test'])).resolves.toStrictEqual([
      searches ? 'test/b.test.js' : 'test/index.js',
    ])
  })

  it('gives links as they are, and stops for a link to nothing', async () => {
    await createFiles(['a.test.js'])
    let root = path.join(directory, 'project')
    await symlink('a.test.js', path.join(root, 'b.test.js'))

    await expect(find(['*.test.js'])).resolves.toStrictEqual([
      'a.test.js',
      'b.test.js',
    ])

    await symlink('missing.js', path.join(root, 'c.test.js'))

    await expect(find(['*.test.js'])).rejects.toThrow('run c.test.js, which is')
  })

  it('takes the answer of another Node', async () => {
    await createFiles(['test/a.js', 'test/b.js'])
    let shim = path.join(directory, 'shim.cjs')
    let node = path.join(directory, 'node')
    await writeFile(shim, "require('node:fs').globSync = () => ['test/b.js']")
    await writeFile(
      node,
      `#!/bin/sh\nexec "${process.execPath}" --require "${shim}" "$@"\n`,
      { mode: 0o755 },
    )

    await expect(find(['test/*.js'], { node })).resolves.toStrictEqual([
      'test/b.js',
    ])
  })

  it('tells why another Node gives no answer', async () => {
    let node = path.join(directory, 'none')

    await expect(find(['*.js'], { node })).rejects.toThrow(
      `mootant cannot list the test files with Node at ${node}: spawn ${node} ENOENT`,
    )
  })
})
