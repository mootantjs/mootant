import { writeFile, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listNodeTestFiles } from '../../../adapters/node-test/list-node-test-files'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Creates a project with empty files.
 *
 * @param files - Paths relative to the project.
 */
async function createProject(files: string[]): Promise<void> {
  root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-files-')))
  await Promise.all(
    files.map(async file => {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true })
      await writeFile(path.join(root, file), '')
    }),
  )
}

/**
 * Lists test files relative to the project.
 *
 * @param patterns - Files, directories and globs.
 * @param defaults - Default globs.
 * @returns Sorted relative paths.
 */
function list(patterns: string[], defaults: string[]): string[] {
  return listNodeTestFiles(root, patterns, defaults)
    .map(file => path.relative(root, file))
    .toSorted()
}

describe('listNodeTestFiles', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('matches the default globs outside node_modules and dot directories', async () => {
    await createProject([
      'a.test.js',
      'src/b.test.js',
      'node_modules/c/c.test.js',
      '.cache/d.test.js',
      '.e.test.js',
      'f.js',
    ])

    expect(list([], ['**/*.test.js'])).toStrictEqual([
      'a.test.js',
      'src/b.test.js',
    ])
  })

  it('takes a file whose name holds brackets as it is, and reads such a word as a glob only when no file has that name', async () => {
    await createProject(['src/[id].test.js', 'src/i.test.js', 'src/d.test.js'])

    expect(list(['src/[id].test.js'], [])).toStrictEqual(['src/[id].test.js'])

    await rm(path.join(root, 'src/[id].test.js'))

    expect(list(['src/[id].test.js'], [])).toStrictEqual([
      'src/d.test.js',
      'src/i.test.js',
    ])
  })

  it('takes files as they are, directories with the defaults, and globs', async () => {
    await createProject([
      'node_modules/x/x.test.js',
      'test/a.test.js',
      'test/unit/b.test.js',
      'spec/c.spec.js',
      'other.test.js',
    ])

    expect(
      list(
        [
          './node_modules/x/x.test.js',
          path.join(root, 'test'),
          'spec/*.spec.js',
          'missing.test.js',
          'spec/c.spec.js',
        ],
        ['**/*.test.js'],
      ),
    ).toStrictEqual([
      'node_modules/x/x.test.js',
      'spec/c.spec.js',
      'spec/c.spec.js',
      'test/a.test.js',
      'test/unit/b.test.js',
    ])
    expect(list(['.'], ['**/*.test.js'])).toStrictEqual([
      'other.test.js',
      'test/a.test.js',
      'test/unit/b.test.js',
    ])
  })

  it('searches a folder whose name reads as a glob, and matches globs as Node does', async () => {
    await createProject([
      '[ab]/x.test.js',
      'a/y.test.js',
      'spec/x1.js',
      'spec/x2.js',
      'spec/.x3.js',
      'spec/y.js',
    ])

    expect(list(['[ab]'], ['**/*.test.js'])).toStrictEqual(['[ab]/x.test.js'])
    expect(list(['spec/x{1..2}.js', './spec/@(.x3|z).js'], [])).toStrictEqual([
      'spec/.x3.js',
      'spec/x1.js',
      'spec/x2.js',
    ])
  })

  it('gives links to files as they are, but no folders and no links to nothing', async () => {
    await createProject(['a.test.js'])
    await symlink('a.test.js', path.join(root, 'b.test.js'))
    await symlink('missing.js', path.join(root, 'c.test.js'))
    await mkdir(path.join(root, 'd.test.js'))

    expect(list(['*.test.js'], [])).toStrictEqual(['a.test.js', 'b.test.js'])
  })
})
