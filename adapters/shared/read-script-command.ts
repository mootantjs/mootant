import { findScriptCommand } from './find-script-command'
import { expandWords } from './expand-words'

/**
 * Finds the first simple command of the command lines that `read` takes
 * (`findScriptCommand`) and gives what `read` makes of it once the shell that
 * runs the scripts has expanded its globs (`expandWords`), so that a glob
 * without quotes after a flag gives the flag one path and the others to the
 * runner, as in the project's own run.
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
  read: Parameters<typeof findScriptCommand<Command>>[1],
  place: { shell: string; root: string },
): Promise<Command | null> {
  let found = findScriptCommand(sources, (words, exported) =>
    read(words, exported) === null ? null : { exported, words },
  )
  return found === null ? null : (
      read(
        await expandWords(found.words, place.root, place.shell),
        found.exported,
      )
    )
}
