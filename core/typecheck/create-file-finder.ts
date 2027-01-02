import { realpathSync } from 'node:fs'
import path from 'node:path'

/**
 * Creates the search of the files of a program by their real path: the path the
 * program gives a file, else that path with its links resolved, as a program
 * read through a link names its files by it.
 *
 * @param listSources - Lists the names the program gives its files, without
 *   declaration files; asked once, by the first search.
 * @returns Search that takes a real absolute path and gives the name of the
 *   file in the program, or null when the program leaves it out.
 */
export function createFileFinder(
  listSources: () => string[],
): (absolute: string) => string | null {
  let sources: string[] = []
  let names: Map<string, string> | null = null
  let reals: Map<string, string> | null = null
  return absolute => {
    if (names === null) {
      sources = listSources()
      names = new Map(sources.map(name => [path.resolve(name), name]))
    }
    let found = names.get(absolute)
    if (found === undefined) {
      reals ??= new Map(
        sources.map(name => [realpathSync.native(path.resolve(name)), name]),
      )
      found = reals.get(absolute)
    }
    return found ?? null
  }
}
