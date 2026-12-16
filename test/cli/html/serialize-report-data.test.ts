import { describe, expect, it } from 'vitest'

import { serializeReportData } from '../../../cli/html/serialize-report-data'
import { createHtmlReport } from '../../helpers/create-html-report'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

describe('serializeReportData', () => {
  it('escapes what could end the script element or open a comment', () => {
    let report = createHtmlReport()
    report.files[0]!.source = `</script><!-- ${LINE_SEPARATOR}`
    let json = serializeReportData(report)

    expect(json).not.toContain('<')
    expect(json).toContain(`\\u003c/script>\\u003c!-- ${LINE_SEPARATOR}`)
    expect(JSON.parse(json)).toStrictEqual(report)
  })
})
