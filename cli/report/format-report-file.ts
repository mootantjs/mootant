import type { ReportFileFormat } from '../../types/run/report-file'
import type { RunReport } from '../../types/report/run-report'
import type { createGitLocator } from './create-git-locator'
import type { RunResult } from '../../types/run/run-result'

import { buildPageReport } from '../html/build-page-report'
import { formatSarifReport } from './format-sarif-report'
import { pluralize } from '../../core/text/pluralize'
import { buildRunReport } from './build-run-report'

/**
 * What the report files of a run are made from.
 */
export interface ReportFileContext {
  /**
   * Gives what places results in the git repository, only when a report needs
   * it: the project root as `getRepositoryPath` gives it and the mover of
   * positions to the lines of git.
   */
  getRepository(): Promise<{
    locate: ReturnType<typeof createGitLocator>
    base: string
  }>

  /**
   * Report of the run as the command prints it.
   */
  report: RunReport

  /**
   * Outcome of the run.
   */
  result: RunResult

  /**
   * Command line of a re-check before `--mutant`.
   */
  recheck: string

  /**
   * Command line of the run with its `--report` paths.
   */
  command: string
}

/**
 * Contents of a report file.
 */
interface ReportFileContents {
  /**
   * What the command tells of the report once it is written, or null.
   */
  note: string | null

  /**
   * What goes into the file.
   */
  text: string
}

/**
 * Formatter of every report file; the compiler rejects a missing format.
 */
let formatters: Record<
  ReportFileFormat,
  (
    context: ReportFileContext,
  ) => Promise<ReportFileContents> | ReportFileContents
> = {
  async sarif({ getRepository, report }) {
    let { locate, base } = await getRepository()
    let { omitted, text } = formatSarifReport(report, base, locate)
    return {
      note:
        omitted > 0 ?
          `The SARIF report leaves out ${pluralize(omitted, 'more result')}, past the most GitHub shows.`
        : null,
      text,
    }
  },
  async html({ command, recheck, result }) {
    let report = buildPageReport(result, { recheck, command })
    let { formatHtmlReport } = await import('../html/format-html-report')
    return { text: formatHtmlReport(report), note: null }
  },
  json({ recheck, result }) {
    let report = buildRunReport(result, { all: true, recheck })
    return { text: `${JSON.stringify(report)}\n`, note: null }
  },
}

/**
 * Formats a report file of a run, whatever the command prints: a JSON report
 * holds what `--json --all --verbose` prints, every mutant with every field; a
 * SARIF report the mutants to act on, with a note of how many results it left
 * out past the most GitHub shows; an HTML report the page of the run. The page
 * template, with the fonts, styles and client it embeds, loads only for an HTML
 * report.
 *
 * @param format - Which report to make, as the extension of the file names it.
 * @param context - Result and report of the run, its command lines and its
 *   repository.
 * @returns Text of the file and the note.
 */
export async function formatReportFile(
  format: ReportFileFormat,
  context: ReportFileContext,
): Promise<ReportFileContents> {
  return formatters[format](context)
}
