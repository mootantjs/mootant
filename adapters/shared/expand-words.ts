import { expandGlob } from './expand-glob'

/**
 * A shell that hands globs over as written: cmd.exe.
 */
const PLAIN_SHELL = /(?:^|[/\\])cmd(?:\.exe)?$/iu

/**
 * Shells whose `**` matches at any depth, unlike that of `/bin/sh`: Yarn's
 * shell and Bun Shell.
 */
const DEEP_SHELLS = new Set(['yarn', 'bun'])

/**
 * A `**` as a whole part of a path, without quotes.
 */
const DEEP_GLOB = /(?:^|\/)\*\*(?:\/|$)/u

/**
 * Expands the globs of a command as the shell that runs the scripts does before
 * the test runner sees them: against the root as `/bin/sh` does (`expandGlob`),
 * but for cmd.exe, which leaves them to the runner. Under Yarn's shell and Bun
 * Shell a glob with `**` stays too, as they go deeper: the globs of Mocha and
 * Node.js do as well, while Jest gets a pattern of test paths that is none.
 *
 * @param words - Words of the command, with what they keep marked.
 * @param root - Directory the command runs in.
 * @param shell - Name of the shell that runs the scripts (`findScriptShell`).
 * @returns The words that the runner gets, still marked.
 */
export async function expandWords(
  words: readonly string[],
  root: string,
  shell: string,
): Promise<string[]> {
  if (PLAIN_SHELL.test(shell)) {
    return [...words]
  }
  let isDeep = DEEP_SHELLS.has(shell)
  let expanded = await Promise.all(
    words.map(async word =>
      isDeep && DEEP_GLOB.test(word) ? [word] : expandGlob(word, root),
    ),
  )
  return expanded.flat()
}
