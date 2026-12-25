import { realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { findTsconfigProperty } from './find-tsconfig-property'
import { parseTsconfig } from './parse-tsconfig'

/**
 * A `.` or `..` alone or before a separator: the start of a path from the
 * extending file.
 */
const RELATIVE_PATH = /^\.{1,2}(?:[/\\]|$)/u

/**
 * A file that a package may give to extend, unlike the code it exports.
 */
const JSON_FILE = /\.jsonc?$/u

/**
 * Lists the configuration files a `tsconfig.json` file extends, directly: those
 * given by a path, which may end in anything, or leave out `.json` or the
 * `tsconfig.json` of a folder, and those of packages, in a workspace or in
 * `node_modules`. Files that cannot be read or parsed (`parseTsconfig`) are
 * left out.
 *
 * @param file - Absolute path of the `tsconfig.json` file.
 * @returns Absolute paths of the extended files that exist.
 */
export function readTsconfigExtends(file: string): string[] {
  let value = findTsconfigProperty(parseTsconfig(file), 'extends')
  let elements = value?.type === 'ArrayExpression' ? value.elements : [value]
  let specifiers = elements.flatMap(element =>
    element?.type === 'Literal' && typeof element.value === 'string' ?
      [element.value]
    : [],
  )
  let directory = path.dirname(file)
  let files: string[] = []
  for (let specifier of specifiers) {
    let given = path.resolve(directory, specifier)
    let candidates =
      RELATIVE_PATH.test(specifier) || path.isAbsolute(specifier) ?
        [given, `${given}.json`, path.join(given, 'tsconfig.json')]
      : resolvePackage(file, specifier)
    let found = candidates.find(candidate => isFile(candidate))
    if (found !== undefined) {
      files.push(found)
    }
  }
  return files
}

/**
 * Resolves a package `extends` specifier as Node would, the specifier itself
 * and its `tsconfig.json`, following symbolic links, but for the code that the
 * package exports.
 *
 * @param file - Absolute path of the extending file.
 * @param specifier - Package specifier, such as `@company/tsconfig/base`.
 * @returns Real paths of the candidates that resolve.
 */
function resolvePackage(file: string, specifier: string): string[] {
  let require = createRequire(file)
  return [specifier, `${specifier}/tsconfig.json`].flatMap(candidate => {
    try {
      let resolved = realpathSync(require.resolve(candidate))
      return JSON_FILE.test(resolved) ? [resolved] : []
    } catch {
      return []
    }
  })
}

/**
 * Tells whether a path leads to a file.
 *
 * @param candidate - Absolute path.
 * @returns Whether it does; false when it cannot be reached.
 */
function isFile(candidate: string): boolean {
  try {
    return statSync(candidate).isFile()
  } catch {
    return false
  }
}
