import type { RunReportMutant, RunReport } from '../../types/report/run-report'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { createGitLocator } from './create-git-locator'

import { formatWorkflowCommand } from './format-workflow-command'
import { listMutantsToActOn } from './list-mutants-to-act-on'
import { getChangedRegion } from './get-changed-region'
import { formatGithubBody } from './format-github-body'
import { pluralize } from '../../core/text/pluralize'
import { describeMutant } from './describe-mutant'
import { getGithubPath } from './get-github-path'

/**
 * Most annotations of one level GitHub shows for a step.
 */
const MAX_PER_LEVEL = 10

/**
 * Property of a workflow command: its name and value.
 */
type Property = [name: string, value: number | string]

/**
 * Formats the workflow commands that make the results of a run GitHub
 * annotations, in this order: an error when the score is below the threshold,
 * an error for each error diagnostic, then the mutants in the order of the text
 * report (`listMutantsToActOn`), a warning for a surviving or an uncovered one
 * and an error for an errored one. A mutant points at the part it changes
 * (`getChangedRegion`), with columns only when that part is on one line, under
 * the title `Mootant: <mutator> (<status>)` (`describeMutant`), with its diff
 * and notes (`formatGithubBody`). GitHub shows 10 warnings and 10 errors a
 * step, so the commands stop at as many of each, an annotation built only when
 * its level has room, and a notice tells how many were left out. Paths are
 * relative to the root of the repository (`getGithubPath`), and a file outside
 * it gets no location. Lines are counted as git counts them
 * (`createGitLocator`).
 *
 * @param report - Report of a run.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @param locate - Mover of report positions to the lines of git.
 * @returns Commands, one a line; none when there is nothing to annotate.
 */
export function formatGithubAnnotations(
  report: RunReport,
  base: string,
  locate: ReturnType<typeof createGitLocator>,
): string[] {
  let commands: string[] = []
  let shown = { warning: 0, error: 0 }
  let left = 0
  /**
   * Counts an annotation against the most GitHub shows of its level.
   *
   * @param level - Level of the annotation.
   * @returns Whether its level has room for it; when not, it is left out.
   */
  function take(level: 'warning' | 'error'): boolean {
    if (shown[level] < MAX_PER_LEVEL) {
      shown[level] += 1
      return true
    }
    left += 1
    return false
  }
  let { threshold, score } = report.summary
  if (
    score !== null &&
    threshold !== null &&
    score < threshold &&
    take('error')
  ) {
    commands.push(
      formatWorkflowCommand(
        'error',
        [['title', 'Mootant']],
        `Mutation score ${score}% is below the threshold of ${threshold}%.`,
      ),
    )
  }
  for (let diagnostic of report.diagnostics) {
    if (diagnostic.severity === 'error' && take('error')) {
      commands.push(
        formatWorkflowCommand(
          'error',
          [
            ...locateDiagnostic(diagnostic, base, locate),
            ['title', `Mootant: ${diagnostic.code}`],
          ],
          diagnostic.message,
        ),
      )
    }
  }
  for (let mutant of listMutantsToActOn(report)) {
    let level: 'warning' | 'error' =
      mutant.status === 'Error' ? 'error' : 'warning'
    if (take(level)) {
      commands.push(
        formatWorkflowCommand(
          level,
          [
            ...locateMutant(mutant, base, locate),
            ['title', `Mootant: ${describeMutant(mutant)}`],
          ],
          formatGithubBody(mutant),
        ),
      )
    }
  }
  if (left > 0) {
    commands.push(
      formatWorkflowCommand(
        'notice',
        [['title', 'Mootant']],
        `${pluralize(left, 'more annotation')} left out, since GitHub shows ${MAX_PER_LEVEL} warnings and ${MAX_PER_LEVEL} errors a step; the log of this step has them all.`,
      ),
    )
  }
  return commands
}

/**
 * Builds the location properties of a diagnostic: its file, then its line when
 * known, then its column when the line is known too.
 *
 * @param diagnostic - Error diagnostic of the run.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @param locate - Mover of report positions to the lines of git.
 * @returns Properties, none for a problem of the run or a file outside the
 *   repository.
 */
function locateDiagnostic(
  diagnostic: Diagnostic,
  base: string,
  locate: ReturnType<typeof createGitLocator>,
): Property[] {
  if (diagnostic.file === null) {
    return []
  }
  let file = getGithubPath(diagnostic.file, base)
  if (file === null) {
    return []
  }
  let properties: Property[] = [['file', file]]
  if (diagnostic.line !== null) {
    let position = locate(diagnostic.file, {
      column: diagnostic.column ?? 1,
      line: diagnostic.line,
    })
    properties.push(['line', position.line])
    if (diagnostic.column !== null) {
      properties.push(['col', position.column])
    }
  }
  return properties
}

/**
 * Builds the location properties of a mutant: its file, the lines of the part
 * it changes and, when that part is on one line, its columns.
 *
 * @param mutant - Mutant to annotate.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @param locate - Mover of report positions to the lines of git.
 * @returns Properties, none for a file outside the repository.
 */
function locateMutant(
  mutant: RunReportMutant,
  base: string,
  locate: ReturnType<typeof createGitLocator>,
): Property[] {
  let file = getGithubPath(mutant.file, base)
  if (file === null) {
    return []
  }
  let { endColumn, endLine, column, line } = getChangedRegion(mutant, locate)
  if (line !== endLine) {
    return [
      ['file', file],
      ['line', line],
      ['endLine', endLine],
    ]
  }
  return [
    ['file', file],
    ['line', line],
    ['col', column],
    ['endLine', endLine],
    ['endColumn', endColumn],
  ]
}
