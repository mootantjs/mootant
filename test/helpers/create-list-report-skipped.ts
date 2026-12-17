import type { ListReportSkipped } from '../../types/report/list-report-skipped'

/**
 * Builds a skipped candidate at the start of `example.ts`.
 *
 * @param fields - Fields that differ from the defaults: a heuristic
 *   `comparison-operator` candidate at 1:5 that turns `a === null` into
 *   `false`, skipped as equivalent by `proven-comparison` with no mutant it is
 *   left to.
 * @returns Skipped candidate as the report holds it.
 */
export function createListReportSkipped(
  fields: Partial<ListReportSkipped> = {},
): ListReportSkipped {
  return {
    reason: 'the type hints prove the comparison is always false',
    mutator: 'comparison-operator',
    rule: 'proven-comparison',
    category: 'equivalent',
    original: 'a === null',
    replacement: 'false',
    file: 'example.ts',
    heuristic: true,
    column: 5,
    start: 4,
    by: null,
    line: 1,
    end: 14,
    ...fields,
  }
}
