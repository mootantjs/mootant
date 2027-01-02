import path from 'node:path'

/**
 * Lists a directory and every directory above it.
 *
 * @param directory - Absolute path of the directory.
 * @returns The directory first, the root of the file system last.
 */
export function listUpward(directory: string): string[] {
  let directories = [directory]
  let parent = path.dirname(directory)
  while (parent !== directories.at(-1)) {
    directories.push(parent)
    parent = path.dirname(parent)
  }
  return directories
}
