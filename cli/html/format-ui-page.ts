import type { HtmlReport } from '../../types/report/html-report'
import type { LiveData } from '../../types/html/live-data'

import { formatReportPage } from './format-report-page'
import client from './client/live.ts?inline-script'
import styles from './live.css?raw'

/**
 * Builds the page of `mootant run --ui`: the HTML report of the session, with
 * the styles and the client of the live page and what it reads besides the
 * report, such as the token it sends with its requests. Before the first run
 * the page opens on the file list, since the report has files and no mutants
 * yet. The report file never holds any of them (`formatHtmlReport`).
 *
 * @param report - Data of the report of the session.
 * @param data - Token, number of the report and command line of the session.
 * @returns Text of the HTML page.
 */
export function formatUiPage(report: HtmlReport, data: LiveData): string {
  return formatReportPage({ live: { styles, data }, client, report })
}
