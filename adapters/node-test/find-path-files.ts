import path from 'node:path'

import { listNamedTests } from './list-named-tests'
import { readPathKind } from './read-path-kind'

/**
 * Finds the files that `node --test` of Node 20 runs for its words, which are
 * paths there, or for the project root without any: a file as it is, and in a
 * folder the files named as tests (`listNamedTests`), through links too.
 *
 * @param words - Words of the test command after its flags.
 * @param place - Where the command runs.
 * @param place.version - Version of Node, such as `v20.19.0`.
 * @param place.root - Project root.
 * @returns Absolute paths of the files.
 * @throws {Error} When a word names no file or folder, on which Node fails.
 */
export function findPathFiles(
  words: readonly string[],
  place: { version: string; root: string },
): string[] {
  let { version, root } = place
  return (words.length === 0 ? ['.'] : words).flatMap(word => {
    let file = path.resolve(root, word)
    let kind = readPathKind(file)
    if (kind === null) {
      throw new Error(
        `The test command names "${word}", which is no file or folder, and Node ${version} takes no globs, so that command fails; name files or folders in it or set nodeTestAdapter({ files }).`,
      )
    }
    return kind === 'file' ?
        [file]
      : listNamedTests(file, { typescript: false, follow: true, hidden: true })
  })
}
