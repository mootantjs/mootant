/* Cspell:words allexport errexit noglob nounset pipefail shopt xtrace */

import path from 'node:path'

import type { ShellRules } from './types/shell-rules'

import { removeRedirects } from '../shared/remove-redirects'
import { ASSIGNMENT } from '../shared/assignment'
import { KEPT } from '../shared/kept'

/**
 * A command whose output the shell puts in the place of it.
 */
const SUBSTITUTION = /(?<!\0)(?:\$\(|`)/u

/**
 * What a shell replaces with text of its own: a variable, that of cmd.exe
 * included, or a `~` at the start.
 */
const VARIABLE = /(?<!\0)\$[\w{]|%\w+%|^~/u

/**
 * A `*`, `?` or `[` that a shell matches with file names.
 */
const GLOB = /(?<!\0)[*?[]/u

/**
 * A list in braces.
 */
const LIST = /(?<!\0)\{[^}]*,/u

/**
 * The start of a range in braces, such as `{1..3}`.
 */
const RANGE = /(?<!\0)\{-?\w+\.\./u

/**
 * A word after `set` that leaves the words of later commands alone: options but
 * `-f` and the names of those that scripts set. `-f` and `noglob` turn globs
 * off, and other words become those of `$@`.
 */
const HARMLESS =
  /^(?:[+-][a-eg-z]+|allexport|errexit|nounset|pipefail|verbose|xtrace)$/iu

/**
 * Finds what keeps mootant from knowing the test files that the command names:
 * a `set` or `shopt` before it that changes what the shell makes of its words,
 * but for a `set NAME=value`, with which cmd.exe sets a variable to all that
 * follows; a `cd` before it that does not lead back to the root; a word that
 * the shell replaces with text of its own; or one that the shell reads in a way
 * that mootant does not know. A word that starts with `-` names no file.
 *
 * @param files - Words of the command that name test files, once the shell has
 *   expanded them (`expandCommandWords`), with what they keep marked.
 * @param before - Words of each command before it, marked too.
 * @param place - Where the command runs.
 * @param place.rules - Rules of the shell (`getShellRules`).
 * @param place.shell - Name of the shell.
 * @param place.root - Project root.
 * @returns A sentence that tells it and what to do, or null.
 */
export function findCommandProblem(
  files: readonly string[],
  before: readonly (readonly string[])[],
  place: { rules: ShellRules; shell: string; root: string },
): string | null {
  let { rules, shell, root } = place
  let setting = before.find(
    ([name, ...rest]) =>
      name === 'shopt' ||
      (name === 'set' &&
        !ASSIGNMENT.test(rest[0] ?? '') &&
        removeRedirects(rest).some(word => !HARMLESS.test(word))),
  )
  if (setting !== undefined) {
    return `The test command runs after "${setting.join(' ').replaceAll(KEPT, '')}", which changes what the shell makes of its words; set nodeTestAdapter({ files }).`
  }
  let moves = before.filter(([name]) => name === 'cd')
  let folder = moves.reduce(
    (from, [, target = '~']) => path.resolve(from, target),
    root,
  )
  if (folder !== root) {
    return `The test command runs after "${moves.at(-1)!.join(' ').replaceAll(KEPT, '')}", so not in the root of the project as far as mootant can tell; run mootant in that folder, with a configuration file of its own there, or set nodeTestAdapter({ files }) to run its test files from the root.`
  }
  let named = files.filter(word => !word.startsWith('-'))
  for (let file of named) {
    let written = file.replaceAll(KEPT, '')
    if (SUBSTITUTION.test(file)) {
      return 'The test command takes its test files from the output of another command, and mootant runs no command of a project to find them; set nodeTestAdapter({ files }).'
    }
    if (VARIABLE.test(file)) {
      return `mootant cannot tell what ${written} of the test command stands for; set nodeTestAdapter({ files }).`
    }
    if (
      (rules.globs === null && GLOB.test(file)) ||
      (rules.braces === null && LIST.test(file)) ||
      (rules.braces === true && file.includes('**') && RANGE.test(file))
    ) {
      return `mootant does not know how ${shell} reads ${written} of the test command; put it in double quotes, so that Node reads it, or set nodeTestAdapter({ files }).`
    }
  }
  return null
}
