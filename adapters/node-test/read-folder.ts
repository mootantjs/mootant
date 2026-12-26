import type { Dirent } from 'node:fs'

import { readdirSync } from 'node:fs'

/**
 * Lists what a folder holds.
 *
 * @param folder - Absolute path.
 * @returns Its entries, none when it cannot be read.
 */
export function readFolder(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}
