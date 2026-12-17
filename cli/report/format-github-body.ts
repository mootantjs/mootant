import type { RunReportMutant } from '../../types/report/run-report'
import type { TextStyle } from '../../types/cli/text-style'

import { getDisplayWidth } from '../terminal/get-display-width'
import { formatCoveringTest } from './format-covering-test'
import { collapseLineBreaks } from './collapse-line-breaks'
import { createColors } from '../terminal/create-colors'
import { cutToWidth } from '../terminal/cut-to-width'
import { formatDiff } from '../diff/format-diff'
import { markDiff } from '../diff/mark-diff'

/**
 * Columns of the diff and of the notes about a mutant: those of a diff in the
 * text report off a terminal, 160 less its indentation, so both show the same
 * lines.
 */
const WIDTH = 156

/**
 * Style of the diff: the text report's in CI, without colors.
 */
const DIFF_STYLE: TextStyle = {
  colors: createColors(false),
  unicode: true,
  width: WIDTH,
}

/**
 * Formats a mutant to act on for GitHub, as annotations, the job summary and
 * SARIF show it: its source lines as the text report draws them (`formatDiff`),
 * without colors, an empty line, then notes with what the JSON report says
 * about it. An error gets its reason. A survivor or a mutant without coverage
 * gets the test files to extend, or a note that no test file reaches its code,
 * and a survivor its first covering test. Every mutant gets the command that
 * checks it again or, when many paths make it wider than the diff, the hint to
 * add `--mutant` with its id to the command of the run. The reason and the
 * covering test are cut to the width of the diff. So no note grows a job
 * summary or a SARIF report past its size, and GitHub, which cuts the text of
 * an annotation at 4096 characters, shows them whole. A line break in a note
 * shows as `⏎` (`collapseLineBreaks`), so a note stays one line.
 *
 * @param mutant - Surviving, uncovered or errored mutant.
 * @returns Lines joined with line breaks.
 */
export function formatGithubBody(mutant: RunReportMutant): string {
  let notes: string[] = []
  let { message, test } = mutant
  if (mutant.status === 'Error') {
    if (message !== null) {
      let reason = collapseLineBreaks(message)
      notes.push(
        `Reason: ${cutToWidth(reason, { ellipsis: '…', width: WIDTH })}`,
      )
    }
  } else {
    let files = Object.keys(mutant.testFiles!)
    notes.push(
      files.length > 0 ?
        `Extend: ${files.join(', ')}`
      : 'No test file reaches this code yet',
    )
    if (test !== null) {
      let covering = collapseLineBreaks(formatCoveringTest(test))
      notes.push(
        `Covering test: ${cutToWidth(covering, { ellipsis: '…', width: WIDTH })}`,
      )
    }
  }
  let recheck = collapseLineBreaks(mutant.recheck!)
  if (getDisplayWidth(recheck) > WIDTH) {
    recheck = `add --mutant ${mutant.id} to the command of this run`
  }
  notes.push(`Re-check: ${recheck}`)
  return [
    ...formatDiff(markDiff(mutant), DIFF_STYLE),
    '',
    ...notes.map(collapseLineBreaks),
  ].join('\n')
}
