import path from 'node:path'

/**
 * What makes a segment of a glob pattern match more than one name, or the
 * pattern all that the rest of it does not match. A `!`, `+` or `@` elsewhere
 * is part of a name, such as that of a scope in `packages/@scope`, and so are
 * parentheses.
 */
const GLOB_MAGIC = /^!|[!+@]\(|[*?[\\{]/u

/**
 * What keeps the slashes of a pattern from telling how deep it goes.
 */
const UNBOUNDED = /\*\*|\\/u

/**
 * `path.resolve` as this module loads, since code whose reads mootant tracks
 * may replace it.
 */
let resolvePath = path.resolve

/**
 * `path.dirname` as this module loads.
 */
let getDirectory = path.dirname

/**
 * Finds the directories a glob pattern walks. It starts where its fixed
 * segments end, one level up for every `..` after them, since each may leave a
 * directory the pattern entered, and goes down one level for each segment that
 * is left but the last, or all the way when one of them is `**` or a backslash
 * may separate some, as on Windows.
 *
 * @param pattern - Pattern with `/` between its segments.
 * @param cwd - Absolute path the pattern is relative to.
 * @returns Absolute path of the directory, or of the only path that a pattern
 *   without magic matches, and how many levels below it the pattern may enter.
 */
export function getGlobWalk(
  pattern: string,
  cwd: string,
): { directory: string; depth: number } {
  let segments = pattern.split('/')
  let magic = segments.findIndex(segment => GLOB_MAGIC.test(segment))
  if (magic === -1) {
    return { directory: resolvePath(cwd, pattern), depth: 0 }
  }
  let directory = resolvePath(cwd, [...segments.slice(0, magic), ''].join('/'))
  for (let segment of segments.slice(magic)) {
    if (segment === '..') {
      directory = getDirectory(directory)
    }
  }
  return {
    depth: UNBOUNDED.test(pattern) ? Infinity : segments.length - magic - 1,
    directory,
  }
}
