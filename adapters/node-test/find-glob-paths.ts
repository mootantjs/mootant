import path from 'node:path'
import fs from 'node:fs'

import { walkDirectories } from '../shared/walk-directories'
import { getGlobWalk } from '../shared/get-glob-walk'
import { readFolder } from './read-folder'

/**
 * Finds what globs match in a folder, as `node --test` does from Node 22 on:
 * with the glob of the Node that runs mootant, so extended globs, ranges, names
 * with a leading dot, links and letter case read as there, and without entering
 * `node_modules`.
 *
 * @param folder - Absolute path of the folder that relative globs start from.
 * @param globs - Globs, none of them empty.
 * @returns Absolute paths of files, folders and links, in no order.
 */
export function findGlobPaths(
  folder: string,
  globs: readonly string[],
): string[] {
  let found =
    Object.hasOwn(fs, 'globSync') ?
      fs.globSync(globs, {
        exclude: name => name === 'node_modules',
        cwd: folder,
      })
    : globs.flatMap(glob => matchFiles(folder, glob))
  return found.map(file => path.resolve(folder, file))
}

/**
 * Finds what a glob matches on Node 20, which has no `fs.globSync` but reads a
 * glob the same way in `path.matchesGlob`.
 *
 * @param folder - Absolute path of the folder that a relative glob starts from.
 * @param glob - What to match.
 * @returns Paths relative to that folder.
 */
function matchFiles(folder: string, glob: string): string[] {
  let pattern = path.relative(folder, path.resolve(folder, glob))
  let { directory, depth } = getGlobWalk(glob, folder)
  let inside = walkDirectories(directory, fs, {
    follow: false,
    hidden: true,
    depth,
  })
    .filter(found => path.basename(found) !== 'node_modules')
    .flatMap(found =>
      readFolder(found).map(({ name }) => path.join(found, name)),
    )
  return (fs.existsSync(directory) ? [directory, ...inside] : inside)
    .map(file => path.relative(folder, file))
    .filter(file => path.matchesGlob(file, pattern))
}
