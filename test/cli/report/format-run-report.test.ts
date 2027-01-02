import { describe, expect, it } from 'vitest'

import { formatRunAgentReport } from '../../../cli/report/format-run-agent-report'
import { formatRunTextReport } from '../../../cli/report/format-run-text-report'
import { formatRunReport } from '../../../cli/report/format-run-report'
import { slimRunReport } from '../../../cli/report/slim-run-report'
import { createTextStyle } from '../../helpers/create-text-style'
import { createRunReport } from '../../helpers/create-run-report'

/**
 * Command, style and verbosity of the text format.
 */
let options = {
  command: 'mootant run src',
  recheck: 'mootant run src',
  style: createTextStyle(),
  verbose: false,
  idLength: 4,
}

describe('formatRunReport', () => {
  it('formats the text report', () => {
    let report = createRunReport()

    expect(formatRunReport(report, 'text', options)).toBe(
      formatRunTextReport(report, options),
    )
  })

  it('prints the slim report as compact JSON', () => {
    let report = createRunReport()

    let text = formatRunReport(report, 'json', options)

    expect(text).toBe(JSON.stringify(slimRunReport(report)))
  })

  it('formats the report for agents, the same when verbose', () => {
    let report = createRunReport()

    expect(formatRunReport(report, 'agent', options)).toBe(
      formatRunAgentReport(report, options),
    )
    expect(
      formatRunReport(report, 'agent', { ...options, verbose: true }),
    ).toBe(formatRunAgentReport(report, options))
  })

  it('prints the full report as compact JSON when verbose', () => {
    let report = createRunReport()

    let text = formatRunReport(report, 'json', { ...options, verbose: true })

    expect(text).toBe(JSON.stringify(report))
    expect(JSON.parse(text)).toStrictEqual(report)
  })

  it.each([
    { filteredById: false, verbose: false, form: 'slim' },
    { filteredById: true, verbose: false, form: 'slim' },
    { filteredById: false, verbose: true, form: 'full' },
    { filteredById: true, verbose: true, form: 'full' },
  ])(
    'tells in the $form JSON whether ids limited the run ($filteredById)',
    ({ filteredById, verbose }) => {
      let report = { ...createRunReport(), filteredById }

      let text = formatRunReport(report, 'json', { ...options, verbose })

      expect(JSON.parse(text)).toHaveProperty('filteredById', filteredById)
    },
  )

  it.each([
    { incremental: false, verbose: false, form: 'slim' },
    { incremental: true, verbose: false, form: 'slim' },
    { incremental: false, verbose: true, form: 'full' },
    { incremental: true, verbose: true, form: 'full' },
  ])(
    'tells in the $form JSON whether the run was incremental ($incremental)',
    ({ incremental, verbose }) => {
      let report = { ...createRunReport(), incremental }

      let text = formatRunReport(report, 'json', { ...options, verbose })

      expect(JSON.parse(text)).toHaveProperty('incremental', incremental)
    },
  )
})
