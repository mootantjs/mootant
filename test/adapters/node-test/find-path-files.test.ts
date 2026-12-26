import { writeFile, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findPathFiles } from '../../../adapters/node-test/find-path-files'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Finds the files of a command.
 *
 * @param words - Its words after the flags.
 * @returns Sorted relative paths.
 */
function find(words: string[]): string[] {
  return findPathFiles(words, { version: 'v20.19.0', root })
    .map(file => path.relative(root, file))
    .toSorted()
}

describe('findPathFiles', () => {
  beforeEach(async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-paths-')))
    await Promise.all(
      [
        '.a.test.js',
        'a.test.ts',
        'lib/other.js',
        'lib/test-b.mjs',
        'lib/test/c.js',
        'lib/test/[d].js',
        '.gen/e.test.js',
      ].map(async name => {
        let file = path.join(root, name)
        await mkdir(path.dirname(file), { recursive: true })
        await writeFile(file, '')
      }),
    )
    await symlink('lib', path.join(root, 'link'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.each<[string[], string[]]>([
    [
      [],
      [
        '.a.test.js',
        '.gen/e.test.js',
        'lib/test-b.mjs',
        'lib/test/[d].js',
        'lib/test/c.js',
        'link/test-b.mjs',
        'link/test/[d].js',
        'link/test/c.js',
      ],
    ],
    [
      ['lib/test/', 'lib/other.js', 'a.test.ts'],
      ['a.test.ts', 'lib/other.js', 'lib/test/[d].js', 'lib/test/c.js'],
    ],
    [['./lib/test/[d].js'], ['lib/test/[d].js']],
  ])('reads the words %j as paths', (words, files) => {
    expect(find(words)).toStrictEqual(files)
  })

  it('stops for a word that names no path', () => {
    expect(() => find(['lib/other.js', 'lib/*.js'])).toThrow(
      'The test command names "lib/*.js", which is no file or folder, and Node v20.19.0 takes no globs, so that command fails; name files or folders in it or set nodeTestAdapter({ files }).',
    )
  })
})
