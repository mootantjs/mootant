import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'

import type { ProjectTree } from '../../types/cache/project-tree'

import { SKIPPED_DIRECTORIES } from './skipped-directories'

/**
 * How the entry of a symbolic link starts in a project tree
 * (`ProjectTree.entries`).
 */
const LINK = '["link",'

/**
 * Tells whether a test runner finds its test files in the project root alone,
 * where the hash of its tree (`hashProjectTree`) tells of a new one: every path
 * it looks at lies there, in none of the `SKIPPED_DIRECTORIES`, and no link of
 * the project leads to a folder elsewhere, or to nothing there, as a folder can
 * appear. Every link counts, wherever it lies, since test runners differ in the
 * links they follow, but for one to a file elsewhere, such as a shared readme,
 * which leads to no new file, and one named `node_modules`, as in a git
 * worktree, where they look for no tests.
 *
 * @param searched - Absolute paths the test runner looks at
 *   (`CacheInputs.searched`).
 * @param tree - Project tree of the run.
 * @param root - Project root.
 * @returns False when a test file can appear that the hash of the tree does not
 *   tell of.
 */
export function staysInRoot(
  searched: readonly string[],
  tree: ProjectTree,
  root: string,
): boolean {
  let roots = [root, realpathSync.native(root)]
  let targets = [...tree.entries]
    .filter(
      ([name, entry]) =>
        entry.startsWith(LINK) && path.basename(name) !== 'node_modules',
    )
    .map(([name, entry]) =>
      path.resolve(root, name, '..', (JSON.parse(entry) as string[])[1]!),
    )

  /**
   * Tells whether a path lies in the project root, however that is written.
   *
   * @param file - Absolute path, there or not.
   * @returns Whether it does.
   */
  function isInside(file: string): boolean {
    return roots.some(
      base => file === base || file.startsWith(path.join(base, path.sep)),
    )
  }

  /**
   * Tells whether the hash of the tree changes with what a path leads to.
   *
   * @param file - Absolute path, there or not.
   * @returns Whether it does.
   */
  function isWatched(file: string): boolean {
    let names = path.relative(root, file).split(path.sep)
    return isInside(file) && names.every(name => !SKIPPED_DIRECTORIES.has(name))
  }

  /**
   * Tells whether the target of a link leads out of the project root, by its
   * path as written or by its real one.
   *
   * @param target - Absolute path, there or not.
   * @returns Whether it does, false for a file.
   */
  function leadsOut(target: string): boolean {
    try {
      return (
        statSync(target).isDirectory() &&
        ![target, realpathSync.native(target)].every(isInside)
      )
    } catch {
      return !isInside(target)
    }
  }
  return searched.every(isWatched) && !targets.some(leadsOut)
}
