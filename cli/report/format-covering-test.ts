import { collapseLineBreaks } from './collapse-line-breaks'

/**
 * Names a covering test on one line: its file, its line when known and its name
 * in quotes, with a line break in the name shown as `⏎`
 * (`collapseLineBreaks`).
 *
 * @param test - Covering test of a slim or a full report.
 * @param test.line - 1-based line, left out or null when unknown.
 * @param test.file - Path relative to the project root.
 * @param test.name - Full name, suites joined by `>`.
 * @returns Such as `test/a.test.ts:12 "a > works"`.
 */
export function formatCoveringTest(test: {
  line?: number | null
  file: string
  name: string
}): string {
  let line = typeof test.line === 'number' ? `:${test.line}` : ''
  return `${test.file}${line} ${JSON.stringify(collapseLineBreaks(test.name))}`
}
