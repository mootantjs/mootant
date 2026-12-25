import { fileURLToPath } from 'node:url'
import { File } from 'node:buffer'
import path from 'node:path'

/**
 * `path.resolve` as this module loads, since a test may replace it.
 */
let resolvePath = path.resolve

/**
 * `fileURLToPath` as this module loads.
 */
let readFileUrl = fileURLToPath

/**
 * Finds the file that code names for a function of Bun: by a path, which Bun
 * takes from the working directory, by a `file:` URL, by the bytes of a path,
 * or by what `Bun.file` gave for one of these. A text that starts with `file:`
 * is a path like any other. The kinds are told by what they have, not by their
 * class, as a simulated browser has classes of its own. The name of a file in
 * memory is no path, and that of a file in a bucket of S3 is its key there.
 *
 * @param given - What the code gave.
 * @returns Absolute path, or null when it names no file, such as a descriptor.
 */
export function getNamedFile(given: unknown): string | null {
  if (typeof given === 'string') {
    return resolvePath(given)
  }
  if (typeof given !== 'object' || given === null || given instanceof File) {
    return null
  }
  if (ArrayBuffer.isView(given)) {
    return resolvePath(
      Buffer.from(given.buffer, given.byteOffset, given.byteLength).toString(),
    )
  }
  let { href, name } = given as { href?: unknown; name?: unknown }
  if (typeof href === 'string') {
    return href.startsWith('file:') ? readFileUrl(href) : null
  }
  return typeof name === 'string' && !('bucket' in given) ?
      resolvePath(name)
    : null
}
