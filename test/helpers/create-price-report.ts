import type { RunReportMutant, RunReport } from '../../types/report/run-report'

import { createRunReport } from './create-run-report'

/**
 * Line 13 of `src/price.ts`, with the comparison the survivors change.
 */
const CONDITION = '  if (isMember && total >= 50) {'

/**
 * Builds the report of the pull request run that the GitHub prototype of the
 * analysis turned into `test/fixtures/github/prototype-annotations.txt` and
 * `prototype.sarif`: three survivors of `comparison-operator` on line 13 of
 * `src/price.ts`, covered by one test, and a mutant of `number-literal` on line
 * 14 that no test reaches.
 *
 * @returns Report of the run; a fresh object on every call.
 */
export function createPriceReport(): RunReport {
  let report = createRunReport()
  let template = report.mutants[2]!
  let changes: [id: string, replacement: string][] = [
    ['04410gm51y2t', 'total > 50'],
    /* Cspell:disable-next-line */
    ['bjzvqjpcq0vj', 'total == 50'],
    /* Cspell:disable-next-line */
    ['fpap8r6zcdbf', 'total >= 49'],
  ]
  let survivors = changes.map(([id, replacement]): RunReportMutant => ({
    ...template,
    test: {
      name: 'getDiscount > gives members 5% off',
      file: 'test/price.test.ts',
      line: 10,
    },
    after: [CONDITION.replace('total >= 50', replacement)],
    recheck: `mootant run src --mutant ${id}`,
    testFiles: { 'test/price.test.ts': 1 },
    mutator: 'comparison-operator',
    original: 'total >= 50',
    file: 'src/price.ts',
    before: [CONDITION],
    endColumn: 30,
    replacement,
    endLine: 13,
    column: 19,
    line: 13,
    id,
  }))
  report.mutants = [
    ...survivors,
    {
      ...template,
      recheck: 'mootant run src --mutant cez51e5bcx69',
      testFiles: { 'test/price.test.ts': 0 },
      mutator: 'number-literal',
      before: ['    return 7'],
      after: ['    return 8'],
      status: 'NoCoverage',
      file: 'src/price.ts',
      id: 'cez51e5bcx69',
      replacement: '8',
      coveredBy: [],
      endColumn: 13,
      original: '7',
      endLine: 14,
      column: 12,
      test: null,
      line: 14,
      tests: 0,
    },
  ]
  report.mutators = [
    {
      description:
        "Moves a comparison's boundary or literal, flips its direction, or makes it constant: the minimal set that subsumes all other comparison mutants.",
      url: 'https://mootant.org/mutators/comparison-operator',
      id: 'comparison-operator',
      mutants: 3,
    },
    {
      url: 'https://mootant.org/mutators/number-literal',
      description: 'Adds one to a numeric constant.',
      id: 'number-literal',
      mutants: 1,
    },
  ]
  return report
}
