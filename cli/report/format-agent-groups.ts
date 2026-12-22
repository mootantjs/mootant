import type { SlimListReportMutant } from '../../types/report/slim-list-report'

/**
 * Row of the agent report: a mutant or a skipped candidate.
 */
export interface AgentRow {
  /**
   * Slim mutant of the row (`slimListMutant`), whose source line at its focus
   * is printed above the row when it differs from the one above; left out for a
   * row without one, such as a killed mutant or a skipped candidate.
   */
  mutant?: Pick<SlimListReportMutant, 'before' | 'focus' | 'line'>

  /**
   * Dotted names of the declarations around the row, null at the top level;
   * left out for a row outside the declarations, such as a skipped candidate.
   */
  scope?: string | null

  /**
   * The row, then its details, without indentation.
   */
  lines: string[]

  /**
   * File of the row, relative to the root.
   */
  file: string
}

/**
 * Lays out the rows of the agent report by file: an empty line and the path
 * before the rows of each file, then each row two spaces in with its details
 * four spaces in. Above a row with a scope comes `@` and its declarations, or
 * `@ top level`, for the first such row of a file and when they differ from the
 * ones above. Above a row with a mutant comes its source line as
 * `<line>|<source>` when that differs from the one above under the same `@`:
 * the line of its focus as the slim report shows it, with `…` where it was
 * cut.
 *
 * @param rows - Rows in the order to print, those of a file together.
 * @returns Lines of the groups, each group after an empty line.
 */
export function formatAgentGroups(rows: readonly AgentRow[]): string[] {
  let lines: string[] = []
  let file: string | null = null
  let scope: undefined | string | null
  let source: string | null = null
  for (let row of rows) {
    if (row.file !== file) {
      lines.push('', row.file)
      ;({ file } = row)
      scope = undefined
      source = null
    }
    if (row.scope !== undefined && row.scope !== scope) {
      lines.push(`@ ${row.scope ?? 'top level'}`)
      ;({ scope } = row)
      source = null
    }
    let { mutant } = row
    if (mutant) {
      let { line } = mutant.focus ?? mutant
      let text = `${line}|${mutant.before[line - mutant.line]!}`.trimEnd()
      if (text !== source) {
        lines.push(text)
        source = text
      }
    }
    let [first, ...details] = row.lines
    lines.push(`  ${first}`, ...details.map(detail => `    ${detail}`))
  }
  return lines
}
