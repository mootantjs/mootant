import { describe, expect, it } from 'vitest'

import type { LiveData } from '../../../types/html/live-data'

import { createHtmlReport } from '../../helpers/create-html-report'
import { formatUiPage } from '../../../cli/html/format-ui-page'
import liveStyles from '../../../cli/html/live.css?raw'

/**
 * What the live page of these tests reads besides the report.
 */
const DATA: LiveData = {
  command: 'mootant run src --ui',
  token: '0123abcd',
  report: 1,
}

/**
 * Reads what the live page reads besides the report.
 *
 * @param page - Text of the HTML page.
 * @returns Parsed content of its `live-data` element.
 */
function readLiveData(page: string): unknown {
  return JSON.parse(
    /<script type="application\/json" id="live-data">(?<json>.*?)<\/script>/u.exec(
      page,
    )!.groups!['json']!,
  )
}

/**
 * Lists the ids of the JSON elements of a page.
 *
 * @param page - Text of the HTML page.
 * @returns Ids of the `<script type="application/json">` elements, in page
 *   order.
 */
function listDataIds(page: string): string[] {
  return [
    ...page.matchAll(/<script type="application\/json" id="(?<id>[^"]+)">/gu),
  ].map(match => match.groups!['id']!)
}

describe('formatUiPage', () => {
  it('builds the page of the report with the data, styles and client of the live page', () => {
    let page = formatUiPage(createHtmlReport(), DATA)

    expect(listDataIds(page)).toStrictEqual(['report-data', 'live-data'])
    expect(readLiveData(page)).toStrictEqual(DATA)
    expect(page).toContain(`${liveStyles}</style>`)
    expect(page).toContain('<title>cart · mootant report</title>')
    expect(page).toContain('EventSource')
    expect(page).toContain('x-mootant-token')
  })
})
