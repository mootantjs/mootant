import type { BunCase } from '../../adapters/bun/types/bun-case'

/**
 * Creates the case of a passed test of Bun's report.
 *
 * @param name - Suites and title of the test, joined by `>`.
 * @param fields - Fields that differ.
 * @returns What the report has of the test.
 */
export function createBunCase(
  name: string,
  fields: Partial<BunCase> = {},
): BunCase {
  return {
    title: name.split(' > ').at(-1)!,
    outcome: 'passed',
    timedOut: false,
    message: null,
    duration: 1,
    line: 1,
    name,
    ...fields,
  }
}
