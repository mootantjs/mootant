import path from 'node:path'

import { findLockfile } from '../../core/cache/find-lockfile'

/**
 * Lists the folders that belong to a project, as in a workspace: the root and
 * those above it up to the one with the lockfile (`findLockfile`).
 *
 * @param root - Project root.
 * @returns Absolute paths, the root first; only the root without a lockfile.
 */
export function listUpperFolders(root: string): string[] {
  let lockfile = findLockfile(root)
  let top = lockfile === null ? root : path.dirname(lockfile)
  let folders = [root]
  while (folders.at(-1) !== top) {
    folders.push(path.dirname(folders.at(-1)!))
  }
  return folders
}
