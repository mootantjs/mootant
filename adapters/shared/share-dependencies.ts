/**
 * Gives a unit the list of what its test file depended on in the dry run, when
 * that has everything the unit depended on, so that the units of a test file
 * share one list. Their facts stay in memory until the last unit of the run
 * ended, and a list may have thousands of paths. What only the dry run depended
 * on changes nothing, since every verdict of the test file depends on it
 * anyway.
 *
 * @param dependencies - Absolute paths that the unit depended on, sorted.
 * @param known - Those of the dry run, sorted, or none when it could not tell.
 * @returns The list of the dry run, or that of the unit.
 */
export function shareDependencies(
  dependencies: string[],
  known: undefined | string[] | null,
): string[] {
  if (!known) {
    return dependencies
  }
  let found = 0
  for (let file of known) {
    if (file === dependencies[found]) {
      found += 1
    }
  }
  return found === dependencies.length ? known : dependencies
}
