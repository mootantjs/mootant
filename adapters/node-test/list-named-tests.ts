import path from 'node:path'
import fs from 'node:fs'

import { walkDirectories } from '../shared/walk-directories'
import { readPathKind } from './read-path-kind'
import { readFolder } from './read-folder'

/**
 * The extension of a script.
 */
const SCRIPT = /\.[cm]?js$/u

/**
 * The extension of a script or of its TypeScript form.
 */
const TYPED_SCRIPT = /\.[cm]?[jt]s$/u

/**
 * The name of a test file, without its extension.
 */
const TEST_NAME = /^test(?:-.+)?$|.[-._]test$/u

/**
 * Lists the test files in a folder by their names, as Node 20 does: every
 * script in a folder named `test` and below it, the given folder included,
 * elsewhere those named `test`, `test-*`, `*.test`, `*-test` or `*_test`, but
 * for those in `node_modules`. Folders that cannot be read hold none.
 *
 * @param folder - Absolute path of the folder.
 * @param options - What counts.
 * @param options.typescript - Whether TypeScript files are scripts too.
 * @param options.follow - Whether links are followed.
 * @param options.hidden - Whether names that start with a dot count, those of
 *   folders too.
 * @returns Absolute paths of the files, those of links as they are.
 */
export function listNamedTests(
  folder: string,
  options: { typescript: boolean; follow: boolean; hidden: boolean },
): string[] {
  let { typescript, follow, hidden } = options
  let script = typescript ? TYPED_SCRIPT : SCRIPT
  let parent = path.dirname(folder)
  return walkDirectories(folder, fs, options).flatMap((directory, index) => {
    if (index > 0 && path.basename(directory) === 'node_modules') {
      return []
    }
    let isTestFolder = path
      .relative(parent, directory)
      .split(path.sep)
      .includes('test')
    return readFolder(directory)
      .filter(({ name }) => {
        let bare = name.replace(script, '')
        return (
          bare !== name &&
          (hidden || !name.startsWith('.')) &&
          (isTestFolder || TEST_NAME.test(bare))
        )
      })
      .map(entry => ({ file: path.join(directory, entry.name), entry }))
      .filter(
        ({ entry, file }) =>
          entry.isFile() ||
          (follow && entry.isSymbolicLink() && readPathKind(file) === 'file'),
      )
      .map(({ file }) => file)
  })
}
