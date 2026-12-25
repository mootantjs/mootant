import type { Dirent } from 'node:fs'

import { readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { DetectionScore } from '../../types/adapter/built-in-adapters'

import { stripByteOrderMark } from '../../core/text/strip-byte-order-mark'
import { locatePackage } from '../../core/files/locate-package'
import { readTestChains } from '../shared/read-test-scripts'
import { listUpperFolders } from './list-upper-folders'
import { readBunCall } from './read-bun-call'

/**
 * A `[test]` table of a `bunfig.toml`, or one below it.
 */
const TEST_TABLE = /^\s*\[\s*test\s*[.\]]/mu

/**
 * Files that show a project uses Bun.
 */
const BUN_FILES = ['bunfig.toml', 'bun.lock', 'bun.lockb']

/**
 * Packages with the types of Bun.
 */
const TYPE_PACKAGES = ['@types/bun', 'bun-types']

/**
 * Packages of the other runners that a project has to install.
 */
const OTHER_RUNNERS = ['vitest', 'jest', 'mocha']

/**
 * Names of the files that Bun takes for test files.
 */
const TEST_FILE = /[._](?:spec|test)\.[cm]?[jt]sx?$/u

/**
 * The quoted module name `bun:test`, as an import or a `require()` writes it.
 */
const BUN_TEST_IMPORT = /["'`]bun:test["'`]/u

/**
 * Tells how surely a project runs its tests with Bun: the first script it runs
 * its tests with calls `bun test`, as the start reads it (2); a later one does,
 * the `bunfig.toml` of the root has a `[test]` table, or a test file names
 * `bun:test` in a project that shows Bun and has no other runner (1); or none
 * of these (0). A lockfile of Bun alone tells how a project installs its
 * packages, not how it tests, and an import of `bun:test` alone may be one of a
 * few tests for Bun beside another runner.
 *
 * @param root - Project root.
 * @returns Score of the detection.
 */
export async function scoreBun(root: string): Promise<DetectionScore> {
  let scripts = await readTestChains(root)
  let calls = scripts.map(({ chain }) =>
    chain.some(words => readBunCall(words, []) !== null),
  )
  if (calls[0]) {
    return 2
  }
  if (
    calls.includes(true) ||
    TEST_TABLE.test(await readText(path.join(root, 'bunfig.toml')))
  ) {
    return 1
  }
  return (await countsImport(root)) && (await importsBunTest(root)) ? 1 : 0
}

/**
 * Checks whether an import of `bun:test` tells how a project runs its tests:
 * its `package.json` lists no other runner in its dependencies or development
 * dependencies, nor does a Vitest resolve from the root, such as one that only
 * a package of the workspace lists, but it lists the types of Bun, or a folder
 * from the root up to the one of the lockfile has a `bunfig.toml` or a lockfile
 * of Bun.
 *
 * @param root - Project root.
 * @returns True when it does.
 */
async function countsImport(root: string): Promise<boolean> {
  let packages = {}
  try {
    let manifest = JSON.parse(
      stripByteOrderMark(await readText(path.join(root, 'package.json'))),
    ) as { devDependencies?: object; dependencies?: object }
    packages = { ...manifest.dependencies, ...manifest.devDependencies }
  } catch {}
  /**
   * Checks whether the `package.json` lists one of some packages.
   *
   * @param names - Names of the packages.
   * @returns True when it does.
   */
  function lists(names: readonly string[]): boolean {
    return names.some(name => Object.hasOwn(packages, name))
  }
  return (
    !lists(OTHER_RUNNERS) &&
    locatePackage('vitest', root) === null &&
    (lists(TYPE_PACKAGES) ||
      listUpperFolders(root).some(folder =>
        BUN_FILES.some(name => existsSync(path.join(folder, name))),
      ))
  )
}

/**
 * Checks the test files of a folder, then those of the folders in it, until one
 * names `bun:test`, but none in `node_modules`, in a folder whose name starts
 * with a dot or in one that cannot be read.
 *
 * @param folder - Absolute path of the folder.
 * @returns True when a test file names `bun:test`.
 */
async function importsBunTest(folder: string): Promise<boolean> {
  let entries: Dirent[] = []
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch {}
  let texts = await Promise.all(
    entries
      .filter(entry => entry.isFile() && TEST_FILE.test(entry.name))
      .map(({ name }) => readText(path.join(folder, name))),
  )
  return entries
    .filter(
      entry =>
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        entry.name !== 'node_modules',
    )
    .reduce(
      async (previous, { name }) =>
        (await previous) || importsBunTest(path.join(folder, name)),
      Promise.resolve(texts.some(text => BUN_TEST_IMPORT.test(text))),
    )
}

/**
 * Reads a text file.
 *
 * @param file - Absolute path.
 * @returns Its text, or an empty one when it cannot be read.
 */
async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return ''
  }
}
