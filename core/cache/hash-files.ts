import { createReadStream, readFile, stat } from 'node:fs'
import { realpath, readdir } from 'node:fs/promises'
import { createHash, hash } from 'node:crypto'
import { promisify } from 'node:util'

import { compareCodeUnits } from '../compare-code-units'
import { runWithLimit } from './run-with-limit'
import { UNKNOWN_HASH } from './unknown-hash'

/**
 * Most files read at once, so a large project does not run out of file
 * descriptors.
 */
const READ_LIMIT = 32

/**
 * Size in bytes above which a file is read as a stream rather than whole, so a
 * large file never sits in memory at once, and one over the 2 GiB that a whole
 * read takes gets a hash too.
 */
const STREAM_SIZE = 16 * 1024 * 1024

/**
 * Names that the hash of the project root leaves out: the folder of installed
 * packages, where mootant keeps its cache and which it makes in a root that has
 * none, and the folder where mootant may write its reports after a run. Both
 * are made in the root only, so in any other directory they count as other
 * names do.
 */
const LEFT_OUT = new Set(['node_modules', '.mootant'])

/**
 * Tells what a path is and its size. Together with `readContent` it runs for
 * every file of a project, where the functions of `node:fs` take less time than
 * those of `node:fs/promises`.
 */
let readStats = promisify(stat)

/**
 * Reads a file whole.
 */
let readContent = promisify(readFile)

/**
 * Hashes the contents of files, each file once, a few at a time, a large one as
 * a stream (`STREAM_SIZE`); a directory is hashed by the names in it, those of
 * directories marked, so adding, removing or replacing a file with a directory
 * changes it, while a change inside a directory in it does not. The names
 * `node_modules` and `.mootant` are left out of the names in the project root,
 * listed by its path as given or by its real path (`LEFT_OUT`). A path that is
 * neither a file nor a directory, such as a device, a pipe or a socket, is
 * never read, as reading `/dev/stdin` or a pipe would wait for its writer and
 * `/dev/zero` never ends: its content is unknown, which differs from a missing
 * file.
 *
 * @param paths - Absolute paths, duplicates allowed.
 * @param root - Project root.
 * @returns SHA-256 of each file in hex by path, `UNKNOWN_HASH` for a path that
 *   is neither a file nor a directory, or null for a file that cannot be read,
 *   such as a missing one.
 */
export async function hashFiles(
  paths: Iterable<string>,
  root: string,
): Promise<Map<string, string | null>> {
  let hashes = new Map<string, string | null>()
  let roots = new Set([await realpath(root), root])
  await runWithLimit([...new Set(paths)], READ_LIMIT, async file => {
    hashes.set(file, await hashPath(file, roots))
  })
  return hashes
}

/**
 * Hashes what a path stands for: the content of a file, or the sorted names in
 * a directory, those in `LEFT_OUT` left out of the root's, each name of a
 * directory followed by `/`, after a marker that sets them apart from a file.
 *
 * @param file - Absolute path.
 * @param roots - Project root, as given and by its real path.
 * @returns SHA-256 in hex, `UNKNOWN_HASH` for a path that is neither a file nor
 *   a directory, or null when the path cannot be read.
 */
async function hashPath(
  file: string,
  roots: ReadonlySet<string>,
): Promise<string | null> {
  try {
    let kind = await readStats(file)
    if (kind.isFile() && kind.size <= STREAM_SIZE) {
      return hash('sha256', await readContent(file))
    }
    if (kind.isFile()) {
      let content = createHash('sha256')
      for await (let chunk of createReadStream(file)) {
        content.update(chunk as Buffer)
      }
      return content.digest('hex')
    }
    if (!kind.isDirectory()) {
      return UNKNOWN_HASH
    }
    let names = (await readdir(file, { withFileTypes: true }))
      .filter(entry => !roots.has(file) || !LEFT_OUT.has(entry.name))
      .map(entry => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .toSorted(compareCodeUnits)
    return createHash('sha256')
      .update(`directory\0${names.join('\0')}`)
      .digest('hex')
  } catch {
    return null
  }
}
