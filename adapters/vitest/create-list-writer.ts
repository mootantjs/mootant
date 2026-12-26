import type { WrittenList } from './types/vitest-host'

/**
 * Creates a writer of the lists of files that test files and units depended on,
 * for the channel between the process of a session and mootant's. Lists of
 * thousands of paths have most paths in common, and the units of a test file
 * share the list of its dry run (`shareDependencies`), so each path crosses
 * once, and a list the reader already has crosses as its number
 * (`createListReader`).
 *
 * @returns Function that writes a list, and one that takes the paths that are
 *   new since it was called last, to send with the written lists.
 */
export function createListWriter(): {
  write(list: string[]): WrittenList
  takePaths(): string[]
} {
  let lists = new WeakMap<string[], number>()
  let paths = new Map<string, number>()
  let fresh: string[] = []
  let count = 0
  return {
    write: list => {
      let known = lists.get(list)
      if (known !== undefined) {
        return known
      }
      lists.set(list, count)
      count += 1
      return list.map(file => {
        let index = paths.get(file)
        if (index === undefined) {
          index = paths.size
          paths.set(file, index)
          fresh.push(file)
        }
        return index
      })
    },
    takePaths: () => {
      let taken = fresh
      fresh = []
      return taken
    },
  }
}
