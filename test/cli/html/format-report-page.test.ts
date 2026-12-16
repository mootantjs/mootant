import { describe, expect, it } from 'vitest'

import type { LiveData } from '../../../types/html/live-data'

import { formatReportPage } from '../../../cli/html/format-report-page'
import { createHtmlReport } from '../../helpers/create-html-report'
import reportStyles from '../../../cli/html/report.css?raw'

/**
 * Client of the pages of these tests in place of a bundle, with a closing tag
 * of a script element in a string.
 */
const CLIENT = 'document.title="</script>"'

/**
 * Styles of the live page of these tests.
 */
const LIVE_STYLES = '.live-test{color:red}'

/**
 * Lists the JSON elements of a page with what they hold.
 *
 * @param page - Text of the HTML page.
 * @returns Id and parsed data of each `<script type="application/json">`
 *   element, in page order.
 */
function readData(page: string): [string, unknown][] {
  return [
    ...page.matchAll(
      /<script type="application\/json" id="(?<id>[^"]+)">(?<json>.*?)<\/script>/gu,
    ),
  ].map(match => [match.groups!['id']!, JSON.parse(match.groups!['json']!)])
}

/**
 * Builds what the live page of these tests reads besides the report.
 *
 * @returns Token, number of the report and a command line with a closing tag of
 *   a script element.
 */
function createLiveData(): LiveData {
  return {
    command: 'mootant run "</script>" --ui',
    token: 'f00d',
    report: 2,
  }
}

/**
 * Reads the styles of a page.
 *
 * @param page - Text of the HTML page.
 * @returns Content of its style element.
 */
function readStyles(page: string): string {
  return /<style>(?<styles>.*)<\/style>/su.exec(page)!.groups!['styles']!
}

describe('formatReportPage', () => {
  it('builds the report file with the data, title and version of the report', () => {
    let report = createHtmlReport()
    report.meta.project = '<cart>'
    let page = formatReportPage({ client: CLIENT, live: null, report })

    expect(readData(page)).toStrictEqual([['report-data', report]])
    expect(page).toContain(String.raw`"project":"\u003ccart>"`)
    expect(page).toContain('<title>&lt;cart&gt; · mootant report</title>')
    expect(page).toContain('<meta name="generator" content="mootant 1.2.3">')
    expect(readStyles(page).endsWith(reportStyles)).toBe(true)
    expect(page).toContain(
      String.raw`<script>document.title="<\/script>"</script>`,
    )
    expect(page).toMatch(/<\/script>\n<\/body>\n<\/html>\n$/u)
  })

  it('adds the live data after the report data and the live styles after the report styles', () => {
    let report = createHtmlReport()
    let data = createLiveData()
    let page = formatReportPage({
      live: { styles: LIVE_STYLES, data },
      client: CLIENT,
      report,
    })

    expect(readData(page)).toStrictEqual([
      ['report-data', report],
      ['live-data', data],
    ])
    expect(page).toContain(
      String.raw`"command":"mootant run \"\u003c/script>\" --ui"`,
    )
    expect(readStyles(page).endsWith(`${reportStyles}${LIVE_STYLES}`)).toBe(
      true,
    )
    expect(page).toContain('<title>cart · mootant report</title>')
    expect(page).toContain('<meta name="generator" content="mootant 1.2.3">')
    expect(page).toContain(
      String.raw`<script>document.title="<\/script>"</script>`,
    )
  })
})
