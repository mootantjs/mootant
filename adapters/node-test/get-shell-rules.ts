/* Cspell:words mksh */

import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { ShellRules } from './types/shell-rules'

/**
 * Whether the POSIX shells that mootant knows by name give a word for each
 * member of a list in braces.
 */
const POSIX_SHELLS = new Map([
  ['busybox', false],
  ['dash', false],
  ['bash', true],
  ['mksh', true],
  ['ash', false],
  ['ksh', true],
])

/**
 * Paths that lead to the shell behind the name `sh`: on macOS a link that its
 * `/bin/sh` reads, elsewhere `/bin/sh` itself.
 */
const SYSTEM_SHELLS = ['/private/var/select/sh', '/bin/sh']

/**
 * The name of cmd.exe.
 */
const CMD = /^cmd(?:\.exe)?$/iu

/**
 * Tells how the shell that runs the scripts reads globs and lists in braces, by
 * its name alone: a project can name a program of its own as the shell, and
 * mootant runs no code of a project to find its tests. So a relative path is no
 * shell that mootant knows, nor is one that reads globs in a way of its own,
 * such as zsh. `sh` is the shell that the system has behind that name, such as
 * dash on Debian and bash on macOS; Yarn's shell and Bun Shell go by `yarn` and
 * `bun`.
 *
 * @param shell - Name of the shell (`findScriptShell`).
 * @returns Its rules.
 */
export function getShellRules(shell: string): ShellRules {
  if (shell === 'yarn' || shell === 'bun') {
    return { globs: 'deep', braces: false }
  }
  let name = path.basename(shell)
  if (name !== shell && !path.isAbsolute(shell)) {
    return { braces: null, globs: null }
  }
  if (CMD.test(name)) {
    return { globs: 'none', braces: false }
  }
  let isSystem = shell === 'sh' || shell === '/bin/sh'
  if (isSystem) {
    name = readSystemShell()
  }
  let braces = POSIX_SHELLS.get(name.replace(/\.exe$/iu, '')) ?? null
  return { globs: braces === null && !isSystem ? null : 'posix', braces }
}

/**
 * Reads the name of the shell that the system has behind `sh`.
 *
 * @returns Base name of its real path, or `sh` when no path leads to it.
 */
function readSystemShell(): string {
  for (let link of SYSTEM_SHELLS) {
    try {
      return path.basename(realpathSync(link))
    } catch {}
  }
  return 'sh'
}
