import type { HtmlReport } from '../../types/report/html-report'

import { formatReportPage } from './format-report-page'
import client from './client/main.ts?inline-script'

/**
 * Builds the HTML report as one file that opens offline: the tokens, base
 * styles and fonts of `@mootant/design`, the styles and icon of the report, its
 * data as JSON in a `<script type="application/json">` element, and the client
 * that renders the pages from it (`formatReportPage`).
 *
 * @param report - Data of the report.
 * @returns Text of the HTML file.
 */
export function formatHtmlReport(report: HtmlReport): string {
  return formatReportPage({ live: null, client, report })
}
