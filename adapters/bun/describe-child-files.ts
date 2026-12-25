import type { Diagnostic } from '../../types/mutant/diagnostic'

import { compareCodeUnits } from '../../core/compare-code-units'
import { getDisplayPath } from '../../core/run/get-display-path'
import { joinNames } from './join-names'

/**
 * Creates the warning about switched files that loaded in processes and workers
 * of the tests, where mootant switches nothing, so that a test could notice a
 * mutant only through its own process.
 *
 * @param children - Switched files, each with the test file whose test started
 *   the process or worker; at least one.
 * @param root - Project root.
 * @returns The warning.
 */
export function describeChildFiles(
  children: ReadonlyMap<string, string>,
  root: string,
): Diagnostic {
  let names = [...children.keys()]
    .toSorted(compareCodeUnits)
    .map(
      file =>
        `${getDisplayPath(file, root)} (${getDisplayPath(children.get(file)!, root)})`,
    )
  let files =
    names.length === 1 ?
      '1 mutated file runs there, so a survivor or a mutant without coverage in it may be false'
    : `${names.length} mutated files run there, so a survivor or a mutant without coverage in them may be false`
  return {
    message: `mootant cannot switch mutants in processes and workers that tests start. ${files}: ${joinNames(names)}.`,
    code: 'unswitched-child',
    severity: 'warning',
    column: null,
    line: null,
    file: null,
  }
}
