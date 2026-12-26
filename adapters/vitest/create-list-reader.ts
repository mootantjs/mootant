import type { WrittenList } from './types/vitest-host'

/**
 * Creates a reader of the lists that a writer of the process of a session wrote
 * (`createListWriter`). It must get every message with lists in the order in
 * which they were sent. Lists that were one in that process are one here too,
 * and so are their paths, which saves the memory of copies.
 *
 * @returns Function that notes the new paths of a message and gives the
 *   function that reads its lists, in the order in which they were written.
 */
export function createListReader(): (
  fresh: string[],
) => (written: WrittenList) => string[] {
  let paths: string[] = []
  let lists: string[][] = []
  return fresh => {
    for (let file of fresh) {
      paths.push(file)
    }
    return written => {
      if (typeof written === 'number') {
        return lists[written]!
      }
      let list = written.map(index => paths[index]!)
      lists.push(list)
      return list
    }
  }
}
