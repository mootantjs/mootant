import type {
  RunReportSummary,
  RunReportMutant,
  RunReport,
} from '../../types/report/run-report'
import type {
  SlimRunReportMutant,
  SlimRunReportKill,
} from '../../types/report/slim-run-report'
import type { RunTextOptions } from './format-run-text-report'
import type { AgentRow } from './format-agent-groups'

import { formatAgentDiagnostic } from './format-agent-diagnostic'
import { formatCoveringTest } from './format-covering-test'
import { collapseLineBreaks } from './collapse-line-breaks'
import { formatAgentChange } from './format-agent-change'
import { formatAgentGroups } from './format-agent-groups'
import { pluralize } from '../../core/text/pluralize'
import { sortByLocation } from './sort-by-location'
import { slimRunMutant } from './slim-run-mutant'

/**
 * Mark between the fields of the first line and before the reason of a row.
 */
const SEPARATOR = ' · '

/**
 * Line that names the parts of the rows, for an agent without the skill.
 */
const LEGEND =
  'legend: @ declaration around the rows below; <line>|<source>; id line:col mutator status [tests=N]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space); ! message; extend = test files to add a test to, for Survived and NoCoverage rows; near = covering test to start from, for Survived rows; each holds for those rows below in the file until replaced'

/**
 * Details a row passes on to the rows below it in its file: the last printed
 * test files to extend and covering test, empty when there were none.
 */
interface KeptDetails {
  extend: string
  file: string
  near: string
}

/**
 * Formats a run report for an AI agent: one line of settings and counts, the
 * command to run mutants again, a legend and the diagnostics, then the mutants
 * of the slim report (`slimRunMutant`), grouped by file under the declaration
 * and source line of their focus (`formatAgentGroups`) and within a file by the
 * position they show, as in the text format (`sortByLocation`). A row has the
 * id, position, mutator and status, the number of covering tests of a survivor,
 * the change (`formatAgentChange`) and the reason of an ignored mutant. A
 * survivor gets the test files to extend and the first covering test, a mutant
 * without coverage the test files, each only when it differs from the one above
 * in the file; an error or compile error gets its message. A killed or
 * timed-out mutant, listed with `--all`, is one row with the test file that
 * killed it. A line break in any field shows as `⏎` (`collapseLineBreaks`), so
 * that each line stays one record.
 *
 * @param report - Report of a run.
 * @param options - Command line to run mutants again.
 * @returns Lines joined with line breaks.
 */
export function formatRunAgentReport(
  report: RunReport,
  options: Pick<RunTextOptions, 'recheck'>,
): string {
  let lines = [formatSummary(report)]
  if (report.mutants.length > 0) {
    lines.push(
      `recheck: ${options.recheck} --format agent --all --mutant <id>`,
      LEGEND,
    )
  }
  for (let diagnostic of report.diagnostics) {
    lines.push(formatAgentDiagnostic(diagnostic))
  }
  let kept: KeptDetails = { extend: '', near: '', file: '' }
  let rows = sortByLocation(report.mutants).map(mutant => getRow(mutant, kept))
  return [...lines, ...formatAgentGroups(rows)]
    .map(collapseLineBreaks)
    .join('\n')
}

/**
 * Builds the row of a mutant with its details.
 *
 * @param mutant - Mutant of the full report.
 * @param kept - Details the rows above passed on, updated for the rows below.
 * @returns One line for a killed or timed-out mutant under the declarations
 *   around it, else the row under the declarations and source line of the
 *   mutant, with its details.
 */
function getRow(mutant: RunReportMutant, kept: KeptDetails): AgentRow {
  let slim = slimRunMutant(mutant)
  let position = mutant.focus ?? mutant
  let start = `${mutant.id} ${position.line}:${position.column} ${mutant.mutator} ${slim.status}`
  if (isKill(slim)) {
    let killedIn = slim.killedIn === undefined ? '' : ` in ${slim.killedIn}`
    let batch = slim.path === 'batch' ? ' (batch)' : ''
    return {
      lines: [`${start}${killedIn}${batch}`],
      scope: mutant.scope,
      file: mutant.file,
    }
  }
  if (kept.file !== mutant.file) {
    Object.assign(kept, { file: mutant.file, extend: '', near: '' })
  }
  let details: string[] = []
  let tests = ''
  if (slim.status === 'Survived') {
    tests = ` tests=${slim.tests!}`
    keepDetail(details, kept, ['extend', getExtend(slim)])
    keepDetail(details, kept, ['near', getNear(slim)])
  } else if (slim.status === 'NoCoverage') {
    keepDetail(details, kept, ['extend', getExtend(slim)])
  } else if (slim.message !== undefined) {
    details.push(`! ${slim.message}`)
  }
  let reason = slim.reason === undefined ? '' : `${SEPARATOR}${slim.reason}`
  return {
    lines: [
      `${start}${tests}  ${formatAgentChange(position)}${reason}`,
      ...details,
    ],
    scope: mutant.scope,
    file: mutant.file,
    mutant: slim,
  }
}

/**
 * Formats the first line: runner, preset, mode with its parallel units and the
 * verdicts of batch tries that may be false, the `--since` revision, the score,
 * the threshold, the counts by status and whether the run passed.
 *
 * @param report - Report of a run.
 * @returns Fields joined with `·`.
 */
function formatSummary(report: RunReport): string {
  let { summary } = report
  let batch =
    summary.totalBatch !== null && summary.totalBatch > 0 ?
      `, ${pluralize(summary.totalBatch, 'batch verdict')} may be false`
    : ''
  return [
    'mootant run',
    report.runnerVersion === null ?
      report.runner
    : `${report.runner} ${report.runnerVersion}`,
    `preset ${report.preset}`,
    `mode ${report.mode}${report.parallelUnits ? ' with parallel units' : ''}${batch}`,
    ...(report.since === null ? [] : [`since ${report.since.ref}`]),
    `score ${formatScore(summary)}`,
    ...(summary.threshold === null ? [] : [`threshold ${summary.threshold}%`]),
    `Killed ${summary.totalKilled} Timeout ${summary.totalTimeout} Survived ${summary.totalSurvived} NoCoverage ${summary.totalNoCoverage} Error ${summary.totalErrorMutants}`,
    `Ignored ${summary.totalIgnored} CompileError ${summary.totalCompileError}`,
    `passed ${summary.passed}`,
  ].join(SEPARATOR)
}

/**
 * Adds a detail that holds for the rows below until replaced, when it differs
 * from the one a row above passed on: `none` when it became empty.
 *
 * @param details - Details of the row, added to.
 * @param kept - Details the rows above passed on, updated.
 * @param detail - Label and value of the detail, empty when there is none.
 */
function keepDetail(
  details: string[],
  kept: KeptDetails,
  detail: [label: 'extend' | 'near', value: string],
): void {
  let [label, value] = detail
  if (value !== kept[label]) {
    details.push(`${label}: ${value === '' ? 'none' : value}`)
    kept[label] = value
  }
}

/**
 * Formats the score with the score of covered mutants.
 *
 * @param summary - Counts of the run.
 * @returns Such as `50% (covered 66.67%)`, or `none` without mutants to score.
 */
function formatScore(summary: RunReportSummary): string {
  if (summary.score === null) {
    return 'none'
  }
  let covered =
    summary.coveredScore === null ? 'none' : `${summary.coveredScore}%`
  return `${summary.score}% (covered ${covered})`
}

/**
 * Tells whether a slim mutant is a killed or timed-out one.
 *
 * @param slim - Slim mutant.
 * @returns True for the short form of a killed or timed-out mutant.
 */
function isKill(
  slim: SlimRunReportMutant | SlimRunReportKill,
): slim is SlimRunReportKill {
  return slim.status === 'Killed' || slim.status === 'Timeout'
}

/**
 * Names the first covering test (`formatCoveringTest`).
 *
 * @param slim - Slim mutant to act on.
 * @returns Such as `test/a.test.ts:12 "a > works"`, or an empty string without
 *   a covering test.
 */
function getNear(slim: SlimRunReportMutant): string {
  return slim.test === undefined ? '' : formatCoveringTest(slim.test)
}

/**
 * Lists the test files to extend, the likeliest first.
 *
 * @param slim - Slim mutant to act on.
 * @returns Paths joined with commas, or an empty string without test files.
 */
function getExtend(slim: SlimRunReportMutant): string {
  return Object.keys(slim.testFiles ?? {}).join(', ')
}
