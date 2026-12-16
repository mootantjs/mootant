import path from 'node:path'

/**
 * Tells whether an absolute path is a target itself or lies inside it.
 *
 * @param file - Absolute path.
 * @param target - Absolute path of a file or a folder.
 * @returns True when the path is the target or inside it.
 */
export function isInside(file: string, target: string): boolean {
  return file === target || file.startsWith(`${target}${path.sep}`)
}
