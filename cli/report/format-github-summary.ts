import type {
  RunReportSummary,
  RunReportMutant,
  RunReport,
} from '../../types/report/run-report'

import { listMutantsToActOn } from './list-mutants-to-act-on'
import { escapeHtml } from '../html/client/escape-html'
import { formatGithubBody } from './format-github-body'
import { pluralize } from '../../core/text/pluralize'
import { cutToWidth } from '../terminal/cut-to-width'
import { formatChange } from '../diff/format-change'
import { describeMutant } from './describe-mutant'
import { formatDuration } from './format-duration'

/**
 * Most mutants the summary shows.
 */
const MAX_MUTANTS = 50

/**
 * Most columns of the command the summary shows: a command line with many
 * paths, such as a glob the shell expanded, could fill the summary alone.
 */
const MAX_COMMAND_WIDTH = 1000

/**
 * Most bytes of the summary before its last line: under the 65,536 characters
 * GitHub takes for a comment, so the summary can be posted to a pull request as
 * well, with room for the line that counts the mutants left out. A step takes 1
 * MiB.
 */
const MAX_BYTES = 65_536 - 512

/**
 * Formats the Markdown a run adds to the job summary of a GitHub Actions step:
 * a heading with whether the run passed and the score with the covered score
 * when it differs and the threshold, the command cut to 1,000 columns, how many
 * error diagnostics failed the run, a table of the counts by status as the text
 * report gives them with the time, then the first 50 mutants to act on in the
 * order of the text report (`listMutantsToActOn`). Each mutant is a collapsed
 * block whose line names the position the text report shows, the mutator and
 * status and the change (`formatChange`), and which opens to its diff and notes
 * (`formatGithubBody`). Mutants stop before the summary passes 65,024 bytes, so
 * it fits a GitHub comment, and a last line counts the ones left out. Text from
 * the report goes into HTML blocks, escaped, where Markdown does not apply, or
 * into a code block, which no line of a body can close: diff lines start with
 * `-` or `+` and notes with their label.
 *
 * @param report - Report of a run.
 * @param command - Command of the run, such as `mootant run src`.
 * @returns Markdown that starts and ends with an empty line, so it stays apart
 *   from what other commands of the step write.
 */
export function formatGithubSummary(
  report: RunReport,
  command: string,
): string {
  let { summary } = report
  let blocks = [
    `### Mootant: ${summary.passed ? 'passed' : 'failed'}, ${formatScore(summary)}`,
    `<p><code>${escapeHtml(cutToWidth(command, { width: MAX_COMMAND_WIDTH, ellipsis: '…' }))}</code></p>`,
  ]
  if (summary.totalErrors > 0) {
    blocks.push(
      `<p>${pluralize(summary.totalErrors, 'error')} failed the run; the log of this step lists them.</p>`,
    )
  }
  blocks.push(formatCounts(summary))
  let mutants = listMutantsToActOn(report)
  let bytes = Buffer.byteLength(blocks.join('\n\n'))
  let shown = 0
  for (let mutant of mutants.slice(0, MAX_MUTANTS)) {
    let block = formatMutant(mutant)
    bytes += Buffer.byteLength(block) + 2
    if (bytes > MAX_BYTES) {
      break
    }
    blocks.push(block)
    shown += 1
  }
  let left = mutants.length - shown
  if (left > 0) {
    blocks.push(
      `<p>And ${pluralize(left, 'more mutant')}; the log of this step lists every one.</p>`,
    )
  }
  return `\n${blocks.join('\n\n')}\n\n`
}

/**
 * Formats the counts by status as a table, with the same columns as the counts
 * of the text report, and the time of the run.
 *
 * @param summary - Counts of the run.
 * @returns Markdown table.
 */
function formatCounts(summary: RunReportSummary): string {
  let columns: [label: string, value: number | string][] = [
    ['Killed', summary.totalKilled],
    ['Survived', summary.totalSurvived],
    ['Timeout', summary.totalTimeout],
    ['No coverage', summary.totalNoCoverage],
  ]
  if (summary.totalErrorMutants > 0) {
    columns.push(['Error', summary.totalErrorMutants])
  }
  columns.push(['Time', formatDuration(summary.duration.total)])
  return [
    `| ${columns.map(([label]) => label).join(' | ')} |`,
    `| ${columns.map(() => '--:').join(' | ')} |`,
    `| ${columns.map(([, value]) => value).join(' | ')} |`,
  ].join('\n')
}

/**
 * Formats a mutant as a collapsed block: a line with its position, mutator,
 * status and change, and a diff code block with its body.
 *
 * @param mutant - Mutant to act on.
 * @returns HTML and Markdown lines of the block.
 */
function formatMutant(mutant: RunReportMutant): string {
  let position = mutant.focus ?? mutant
  let where = `${mutant.file}:${position.line}:${position.column}`
  let change = formatChange(position, { ellipsis: '…', arrow: '→' })
  return [
    `<details><summary><code>${escapeHtml(where)}</code> ${escapeHtml(describeMutant(mutant))} · <code>${escapeHtml(change)}</code></summary>`,
    '',
    '```diff',
    formatGithubBody(mutant),
    '```',
    '',
    '</details>',
  ].join('\n')
}

/**
 * Formats the score as the heading names it.
 *
 * @param summary - Counts of the run.
 * @returns Such as `score 20% (covered 25%), below threshold 80%`, or `no
 *   mutants to score`.
 */
function formatScore(summary: RunReportSummary): string {
  let { coveredScore, threshold, score } = summary
  if (score === null) {
    return 'no mutants to score'
  }
  let text = `score ${score}%`
  if (coveredScore !== score) {
    text += ` (covered ${coveredScore === null ? 'none' : `${coveredScore}%`})`
  }
  if (threshold !== null) {
    text +=
      score >= threshold ?
        `, threshold ${threshold}%`
      : `, below threshold ${threshold}%`
  }
  return text
}
