import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listBorpFiles } from '../../../adapters/node-test/list-borp-files'
import { writePackage } from '../../helpers/write-package'

/**
 * Temporary workspace of the current test.
 */
let directory = ''

/**
 * Root of a project in it.
 */
let root = ''

/**
 * Lists the files of the project as borp runs them.
 *
 * @param strips - Whether Node strips TypeScript types.
 * @returns Sorted relative paths.
 */
function list(strips: boolean): string[] {
  return listBorpFiles(root, strips)
    .map(file => path.relative(root, file))
    .toSorted()
}

describe('listBorpFiles', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-borp-'))
    root = path.join(directory, 'packages/app')
    await writePackage(root, {}, { 'test/b.test.ts': '', 'a.test.js': '' })
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each(['1.0.0', '10.0.0'])(
    'lists the TypeScript tests too for borp %s, which a folder above may hold, whether Node strips types or not',
    async version => {
      await writePackage(path.join(directory, 'node_modules/borp'), { version })

      expect(list(true)).toStrictEqual(['a.test.js', 'test/b.test.ts'])
      expect(list(false)).toStrictEqual(['a.test.js', 'test/b.test.ts'])
    },
  )

  it('goes by whether Node strips types when borp is not installed', () => {
    expect(list(true)).toStrictEqual(['a.test.js', 'test/b.test.ts'])
    expect(list(false)).toStrictEqual(['a.test.js'])
  })

  it.each(['0.9.1', '0.21.0'])(
    'asks for the tests of borp %s, which runs only JavaScript, when some are in TypeScript',
    async version => {
      await writePackage(path.join(root, 'node_modules/borp'), { version })
      let problem = `borp ${version} runs only JavaScript tests, and mootant cannot tell whether test/b.test.ts is compiled for it. If not, set nodeTestAdapter({ files }) to ['**/*.test.{cjs,mjs,js}']. If so, set it to the sources of the tests, and execArgv to ['--import', 'tsx'] when they import .ts files by .js names.`

      expect(() => list(true)).toThrow(problem)
      expect(() => list(false)).toThrow(problem)

      await rm(path.join(root, 'test/b.test.ts'))

      expect(list(true)).toStrictEqual(['a.test.js'])
    },
  )
})
