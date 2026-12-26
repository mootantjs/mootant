import type { WrittenList, ReadLists } from './types/vitest-host'

/**
 * Changes the lists of files that test files and units depended on in what a
 * run gave, in the order in which they stand there.
 *
 * @param result - What a dry run, an isolated run or a batch gave.
 * @param change - Changes one list.
 * @returns Copy of the result with the changed lists.
 */
export function mapReadLists<From extends WrittenList | string[], To>(
  result: ReadLists<From>,
  change: (list: From) => To,
): ReadLists<To> {
  /**
   * Changes the list of an entry that has one.
   *
   * @param entry - Test file of a dry run or inputs of a unit.
   * @returns Copy of the entry with the changed list.
   */
  function changeEntry(entry: { dependencies?: From | null }): {
    dependencies?: null | To
  } {
    let { dependencies, ...others } = entry
    return dependencies === undefined || dependencies === null ?
        { ...others, ...(dependencies === null && { dependencies }) }
      : { ...others, dependencies: change(dependencies) }
  }
  let { inputs, files, units, ...rest } = result
  return {
    ...rest,
    ...(units && {
      units: units.map(({ inputs: own, ...unit }) => ({
        ...unit,
        ...(own !== undefined && { inputs: own && changeEntry(own) }),
      })),
    }),
    ...(inputs && { inputs: inputs.map(changeEntry) }),
    ...(files && { files: files.map(changeEntry) }),
  }
}
