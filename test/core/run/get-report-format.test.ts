import { describe, expect, it } from 'vitest'

import { getReportFormat } from '../../../core/run/get-report-format'

describe('getReportFormat', () => {
  it.each([
    ['mootant.html', 'html'],
    ['mootant.json', 'json'],
    ['mootant.sarif', 'sarif'],
    ['mootant.sarif.json', 'sarif'],
    ['reports/src.ts/Mutation.JSON', 'json'],
    ['/reports.sarif/mootant.json', 'json'],
  ])('reads %s as %s', (file, format) => {
    expect(getReportFormat(file)).toBe(format)
  })

  it.each([
    '',
    '.json',
    'mootant',
    'mootant.txt',
    'reports.json/mootant',
    'mootant.json/',
    'mootant.json/.',
    'mootant.json\\',
  ])('knows no format of %j', file => {
    expect(getReportFormat(file)).toBeNull()
  })
})
