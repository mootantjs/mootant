import { writeFile, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import fs, { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findGlobPaths } from '../../../adapters/node-test/find-glob-paths'

/**
 * Temporary folder of the current test.
 */
let directory = ''

/**
 * Finds paths relative to the project of the test.
 *
 * @param globs - Globs that start from the project.
 * @returns Sorted relative paths.
 */
function find(globs: string[]): string[] {
  let root = path.join(directory, 'project')
  return findGlobPaths(root, globs)
    .map(file => path.relative(root, file))
    .toSorted()
}

describe('findGlobPaths', () => {
  beforeEach(async () => {
    directory = realpathSync(
      await mkdtemp(path.join(tmpdir(), 'mootant-glob-')),
    )
    await Promise.all(
      [
        'project/spec/.gen/x1.js',
        'project/spec/sub/x1.js',
        'project/spec/x1.js',
        'project/spec/x2.js',
        'project/spec/odd.js',
        'project/node_modules/dep/x1.js',
        'project/node_modules/x1.js',
        'shared/x1.js',
      ].map(async name => {
        let file = path.join(directory, name)
        await mkdir(path.dirname(file), { recursive: true })
        await writeFile(file, '')
      }),
    )
    await symlink('sub', path.join(directory, 'project/spec/link'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each<[string[], string[]]>([
    [['spec/@(x1|odd).js'], ['spec/odd.js', 'spec/x1.js']],
    [['spec/!(odd).js'], ['spec/x1.js', 'spec/x2.js']],
    [['spec/x{1..3}.js'], ['spec/x1.js', 'spec/x2.js']],
    [['spec/{x2,odd}.js'], ['spec/odd.js', 'spec/x2.js']],
    [['spec/.gen/*.js'], ['spec/.gen/x1.js']],
    [['spec/{.gen,sub}/x1.js'], ['spec/.gen/x1.js', 'spec/sub/x1.js']],
    [['./spec/*2.js'], ['spec/x2.js']],
    [['**/x1.js'], ['spec/sub/x1.js', 'spec/x1.js']],
    [['../shared/*.js'], ['../shared/x1.js']],
    [
      ['spec/x1.js', 'missing/*.js', 'spec/odd.js'],
      ['spec/odd.js', 'spec/x1.js'],
    ],
    [['spec/s*'], ['spec/sub']],
    [[], []],
  ])(
    'finds what the globs %j match, also in a Node that has no fs.globSync',
    (globs, files) => {
      expect(find(globs)).toStrictEqual(files)

      let { globSync } = fs
      Reflect.deleteProperty(fs, 'globSync')
      try {
        expect(find(globs)).toStrictEqual(files)
      } finally {
        fs.globSync = globSync
      }
    },
  )

  it('gives links as they are', async () => {
    await symlink('missing.js', path.join(directory, 'project/link.js'))

    expect(find(['[ls]*'])).toStrictEqual(['link.js', 'spec'])
  })
})
