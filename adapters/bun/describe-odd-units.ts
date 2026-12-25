import type { Diagnostic } from '../../types/mutant/diagnostic'

/**
 * Creates the warning about units whose results mootant could not read
 * (`buildIsolatedFacts`), as with a Bun of other habits than those it knows.
 * Without it, nothing would say why their mutants end with `Error`.
 *
 * @param odd - Which units these are.
 * @param odd.first - Test file of the first one and what it showed.
 * @param odd.count - How many there were.
 * @param version - Version of the project's Bun.
 * @returns The warning.
 */
export function describeOddUnits(
  odd: { first: string; count: number },
  version: string,
): Diagnostic {
  let { first, count } = odd
  let begin = `mootant could not read what Bun ${version} told of`
  return {
    message:
      count === 1 ?
        `${begin} a run of ${first}. Its mutant has no verdict from it.`
      : `${begin} ${count} runs of test files, the first one of ${first}. Their mutants have no verdict from them.`,
    code: 'worker-crash',
    severity: 'warning',
    column: null,
    line: null,
    file: null,
  }
}
