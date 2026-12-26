import { findChainCommand } from './find-chain-command'
import { parseCommand } from './parse-command'
import { expandWords } from './expand-words'
import { KEPT } from './kept'

/**
 * Finds the first simple command of the command lines, in order, that `read`
 * takes, with the variables that its line exports before it
 * (`findChainCommand`), and gives what `read` makes of it once the shell that
 * runs the scripts has expanded its globs (`expandWords`), so that a glob
 * without quotes after a flag gives the flag one path and the others to the
 * runner, as in the project's own run. Words carry `KEPT` before each character
 * the shell keeps as written that it would expand otherwise.
 *
 * @param sources - Command lines, such as the test scripts of `package.json`.
 * @param read - Reads one simple command from its words and the `NAME=value`
 *   words of each `export` before it in its line, or gives null when it does
 *   not take the command.
 * @param place - Where the command runs.
 * @param place.shell - Name of the shell that runs the scripts.
 * @param place.root - Directory it runs in.
 * @returns What `read` gave for the expanded command, or null when it took
 *   none.
 */
export async function readScriptCommand<Command>(
  sources: readonly string[],
  read: (
    words: readonly string[],
    exported: readonly (readonly string[])[],
  ) => Command | null,
  place: { shell: string; root: string },
): Promise<Command | null> {
  let found: {
    exported: readonly (readonly string[])[]
    words: readonly string[]
  } | null = null
  for (let source of sources) {
    found ??= findChainCommand(parseCommand(source, KEPT), (words, exported) =>
      read(words, exported) === null ? null : { exported, words },
    )
  }
  return found === null ? null : (
      read(
        await expandWords(found.words, place.root, place.shell),
        found.exported,
      )
    )
}
