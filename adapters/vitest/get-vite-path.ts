import path from 'node:path'

/**
 * Turns an absolute path into the form Vite and Vitest know a file by, as the
 * ids of their module graphs and the `related` files Vitest resolves itself
 * hold it: with `/` separators, which on Windows replace `\`.
 *
 * @param file - Absolute path.
 * @returns The path with `/` separators.
 */
export function getVitePath(file: string): string {
  return file.replaceAll(path.sep, '/')
}
