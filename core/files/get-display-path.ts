import path from 'node:path'

/**
 * Builds the path that reports print for an absolute path: relative to the
 * directory that display paths are relative to, with `/` separators, in Unicode
 * normalization form C. That directory itself is `.`.
 *
 * @param absolute - Absolute path; the real path for a file on disk.
 * @param root - Real path of the directory that display paths are relative to.
 * @returns Path relative to the directory, such as `src/cart.ts`.
 */
export function getDisplayPath(absolute: string, root: string): string {
  let relative = path.relative(root, absolute)
  if (relative === '') {
    return '.'
  }
  return relative.replaceAll(path.sep, '/').normalize('NFC')
}
