import type { HtmlReport } from '../../types/report/html-report'
import type { RunResult } from '../../types/run/run-result'

import { getShortIdLength } from '../report/get-short-id-length'
import { buildHtmlReport } from './build-html-report'
import { readProjectName } from './read-project-name'
import { version } from '../../package.json'

/**
 * Builds the data of the HTML report of a result, as the report file and the
 * page of `mootant run --ui` show it: the project name from the root, the
 * shortest unique length of the ids, the version of mootant and the time now.
 *
 * @param result - Result of a run, or of the session of the page.
 * @param options - Command lines of the report and of a re-check.
 * @param options.command - Command line the header shows.
 * @param options.recheck - Command line before `--mutant`.
 * @returns Data of the report.
 */
export function buildPageReport(
  result: RunResult,
  options: { recheck: string; command: string },
): HtmlReport {
  let now = new Date()
  return buildHtmlReport(result, {
    idLength: getShortIdLength(result.listedIds),
    project: readProjectName(result.root),
    recheck: options.recheck,
    command: options.command,
    date: now.toISOString(),
    version,
  })
}
