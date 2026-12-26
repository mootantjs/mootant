import path from 'node:path'

import { findGlobPaths } from './find-glob-paths'
import { readPathKind } from './read-path-kind'

/**
 * Lists the test files that paths and globs name, such as those of the `files`
 * option, which no shell reads first: a file as it is, wherever it is, also
 * when its name reads as a glob; a folder with the default globs inside it; a
 * glob with the files it matches (`findGlobPaths`). Without paths and globs the
 * default globs apply. Missing paths match nothing.
 *
 * @param root - Project root, which relative paths start from.
 * @param patterns - Files, folders and globs.
 * @param defaults - Globs of the tool's default test files.
 * @returns Absolute paths, those of links as they are, a file once for each
 *   pattern that names it.
 */
export function listNodeTestFiles(
  root: string,
  patterns: readonly string[],
  defaults: readonly string[],
): string[] {
  let globs = patterns.length > 0 ? [] : [...defaults]
  let found: string[] = []
  for (let pattern of patterns) {
    let file = path.resolve(root, pattern)
    let kind = readPathKind(file)
    if (kind === null) {
      globs.push(pattern)
    } else {
      found.push(...(kind === 'file' ? [file] : findGlobPaths(file, defaults)))
    }
  }
  return [...found, ...findGlobPaths(root, globs)].filter(
    file => readPathKind(file) === 'file',
  )
}
