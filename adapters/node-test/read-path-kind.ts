import { statSync } from 'node:fs'

/**
 * Tells what a path leads to, through links.
 *
 * @param file - Absolute path, which may be a glob, so of any length.
 * @returns The kind, a file being anything but a folder, or null when nothing
 *   can be read there.
 */
export function readPathKind(file: string): 'folder' | 'file' | null {
  try {
    return statSync(file).isDirectory() ? 'folder' : 'file'
  } catch {
    return null
  }
}
