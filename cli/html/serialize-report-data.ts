import type { HtmlReport } from '../../types/report/html-report'
import type { LiveData } from '../../types/html/live-data'

/**
 * Turns data of the HTML report into JSON that a `<script
 * type="application/json">` element holds as it is: every `<` is written as a
 * JSON escape, so no `</script>` or `<!--` in a source file or a message can
 * end the element or start a comment.
 *
 * @param data - Packed run report with sources and tests, or what the live page
 *   reads besides it.
 * @returns JSON text without a raw `<`.
 */
export function serializeReportData(data: HtmlReport | LiveData): string {
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`)
}
