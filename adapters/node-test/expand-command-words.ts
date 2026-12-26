import path from 'node:path'

import type { ShellRules } from './types/shell-rules'

import { compareCodeUnits } from '../../core/compare-code-units'
import { expandBraces } from '../shared/expand-braces'
import { expandGlob } from '../shared/expand-glob'
import { ASSIGNMENT } from '../shared/assignment'
import { findGlobPaths } from './find-glob-paths'
import { KEPT } from '../shared/kept'

/**
 * A word with a glob or a list in braces in which quotes keep nothing.
 */
const PLAIN_GLOB = /^[^\0*?[{]*[*?[{][^\0]*$/u

/**
 * Expands the words of a command as the shell that runs the scripts does before
 * Node gets them. Under a POSIX shell a list in braces gives a word for each
 * member where the shell does so, though not in a word that sets a variable,
 * and a glob the paths it matches, or itself when it matches none
 * (`expandGlob`). Yarn's shell and Bun Shell read globs and lists as Node does
 * (`findGlobPaths`). Under any other shell the words stay as they are.
 *
 * @param words - Words of the command, with what they keep marked.
 * @param rules - Rules of the shell (`getShellRules`).
 * @param root - Folder the command runs in.
 * @returns The words that Node gets, still marked.
 */
export async function expandCommandWords(
  words: readonly string[],
  rules: ShellRules,
  root: string,
): Promise<string[]> {
  let { braces, globs } = rules
  let given = words.flatMap(word =>
    braces === true && !ASSIGNMENT.test(word) ? expandBraces(word) : [word],
  )
  let expanded = await Promise.all(
    given.map(async word => {
      if (globs === 'deep' && PLAIN_GLOB.test(word)) {
        let start = word.startsWith('./') ? './' : ''
        let found = findGlobPaths(root, [word]).map(
          file =>
            `${start}${path.relative(root, file).replaceAll('$', `${KEPT}$`)}`,
        )
        return found.length === 0 ? [word] : found.toSorted(compareCodeUnits)
      }
      return globs === null || globs === 'none' ?
          [word]
        : expandGlob(word, root)
    }),
  )
  return expanded.flat()
}
