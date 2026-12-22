import type { ListReportSkipped } from '../../types/report/list-report-skipped'
import type { ListReportMutant } from '../../types/report/list-report-mutant'
import type { ListReport } from '../../types/report/list-report'
import type { AgentRow } from './format-agent-groups'

import { formatAgentDiagnostic } from './format-agent-diagnostic'
import { collapseLineBreaks } from './collapse-line-breaks'
import { formatAgentChange } from './format-agent-change'
import { formatAgentGroups } from './format-agent-groups'
import { pluralize } from '../../core/text/pluralize'
import { slimListMutant } from './slim-list-mutant'
import { sortByLocation } from './sort-by-location'

/**
 * Mark between the fields of the first line and before the reason of a row.
 */
const SEPARATOR = ' · '

/**
 * Line that names the parts of the rows, for an agent without the skill.
 */
const LEGEND =
  'legend: @ declaration around the rows below; <line>|<source>; id line:col mutator [Ignored]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space)'

/**
 * Line that starts the skipped candidates and names the parts of their rows.
 */
const SKIPPED_LEGEND =
  'skipped: line:col mutator category/rule [heuristic] [by id]  original → replacement · reason (∅ empty, ⏎ line break, ␣ leading or trailing space)'

/**
 * Formats a list report for an AI agent: one line with the preset and the
 * counts, a legend and the diagnostics, then the mutants, grouped by file under
 * the declaration and source line of their focus (`formatAgentGroups`), each
 * with its id, position, mutator, change (`formatAgentChange`) and, when
 * ignored, its reason. A report with skipped candidates ends with them, one row
 * each with its category, rule and reason, and the id of the mutant it is left
 * to when that is listed. Within a file, rows go by the position they show, as
 * in the text format (`sortByLocation`). A line break in any field shows as `⏎`
 * (`collapseLineBreaks`), so that each line stays one record.
 *
 * @param report - Report of a list run.
 * @returns Lines joined with line breaks.
 */
export function formatAgentReport(report: ListReport): string {
  let { summary } = report
  let ignored =
    summary.totalIgnored > 0 ? `, ${summary.totalIgnored} ignored` : ''
  let skipped =
    summary.totalSkipped === undefined ?
      ''
    : `, ${summary.totalSkipped} skipped`
  let lines = [
    [
      'mootant list',
      `preset ${report.preset}`,
      `${pluralize(summary.totalMutants, 'mutant')} in ${pluralize(summary.totalFiles, 'file')}${ignored}${skipped}`,
      ...(report.since === null ? [] : [`since ${report.since.ref}`]),
    ].join(SEPARATOR),
  ]
  if (report.mutants.length > 0) {
    lines.push(LEGEND)
  }
  for (let diagnostic of report.diagnostics) {
    lines.push(formatAgentDiagnostic(diagnostic))
  }
  lines = [
    ...lines,
    ...formatAgentGroups(sortByLocation(report.mutants).map(getMutantRow)),
  ]
  if (report.skipped && report.skipped.length > 0) {
    lines = [
      ...lines,
      '',
      SKIPPED_LEGEND,
      ...formatAgentGroups(sortByLocation(report.skipped).map(getSkippedRow)),
    ]
  }
  return lines.map(collapseLineBreaks).join('\n')
}

/**
 * Builds the row of a skipped candidate.
 *
 * @param candidate - Skipped candidate of the full report.
 * @returns Row with the position, mutator, category, rule, change and reason,
 *   on its own.
 */
function getSkippedRow(candidate: ListReportSkipped): AgentRow {
  let position = candidate.focus ?? candidate
  let heuristic = candidate.heuristic ? ' heuristic' : ''
  let by =
    candidate.by === null || candidate.by.id === null ?
      ''
    : ` by ${candidate.by.id}`
  return {
    lines: [
      `${position.line}:${position.column} ${candidate.mutator} ${candidate.category}/${candidate.rule}${heuristic}${by}  ${formatAgentChange(position)}${SEPARATOR}${candidate.reason}`,
    ],
    file: candidate.file,
  }
}

/**
 * Builds the row of a mutant.
 *
 * @param mutant - Mutant of the full report.
 * @returns Row with the id, position, mutator, change and the reason of an
 *   ignored mutant, under the declarations and source line of the mutant.
 */
function getMutantRow(mutant: ListReportMutant): AgentRow {
  let slim = slimListMutant(mutant)
  let position = mutant.focus ?? mutant
  let status = slim.status === 'Ignored' ? ' Ignored' : ''
  let reason = slim.reason === undefined ? '' : `${SEPARATOR}${slim.reason}`
  return {
    lines: [
      `${mutant.id} ${position.line}:${position.column} ${mutant.mutator}${status}  ${formatAgentChange(position)}${reason}`,
    ],
    scope: mutant.scope,
    file: mutant.file,
    mutant: slim,
  }
}
