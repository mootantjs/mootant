import type { ShellRules } from './types/shell-rules'

import { parseCommand } from '../shared/parse-command'
import { KEPT } from '../shared/kept'

/**
 * A part of a command line in double quotes, maybe with quotes after a
 * backslash in it, or one without any.
 */
const PART = /"(?:\\"|[^"])*"?|[^"]+/gu

/**
 * Characters that a POSIX shell reads in double quotes and cmd.exe hands over;
 * a backslash before a double quote is left out by both.
 */
const QUOTED = /\\(?!")|[$`]/gu

/**
 * Characters that a POSIX shell reads without quotes and cmd.exe hands over.
 */
const PLAIN = /[$';\\`~]/gu

/**
 * Splits a command line into its simple commands and their words as the shell
 * that runs it does (`parseCommand`), with `KEPT` before what the shell keeps
 * as written. For cmd.exe only double quotes keep words together: a backslash
 * is a part of a path, a single quote is a character like any other, and so is
 * what starts a variable or a home folder on POSIX.
 *
 * @param text - Command line, such as a script of `package.json`.
 * @param rules - Rules of the shell (`getShellRules`).
 * @returns Words of each simple command that has any, in order.
 */
export function parseCommandLine(text: string, rules: ShellRules): string[][] {
  let line =
    rules.globs === 'none' ?
      text.replaceAll(PART, part =>
        part.replaceAll(part.startsWith('"') ? QUOTED : PLAIN, String.raw`\$&`),
      )
    : text
  return parseCommand(line, KEPT)
}
