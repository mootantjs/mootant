import { describe, expect, it } from 'vitest'

import type { RunReportMutant } from '../../../types/report/run-report'

import { formatRunTextReport } from '../../../cli/report/format-run-text-report'
import { getDisplayWidth } from '../../../cli/terminal/get-display-width'
import { formatGithubBody } from '../../../cli/report/format-github-body'
import { createRunReport } from '../../helpers/create-run-report'
import { createTextStyle } from '../../helpers/create-text-style'

/**
 * Line of a diff in the text report: a sign after the indentation of the body
 * of a mutant.
 */
const DIFF_LINE_PATTERN = /^ {4}[+-]/u

/**
 * Finds a mutant of `createRunReport` by its id.
 *
 * @param id - Such as `survived0001`.
 * @returns A fresh copy of that mutant of the report.
 */
function getMutant(id: string): RunReportMutant {
  return createRunReport().mutants.find(mutant => mutant.id === id)!
}

describe('formatGithubBody', () => {
  it('gives a survivor its diff, the test files to extend, the first covering test and the re-check command', () => {
    expect(formatGithubBody(getMutant('survived0001'))).toMatchInlineSnapshot(`
      "- return size < limit
      + return size <= limit

      Extend: test/cart.test.ts, test/other.test.ts
      Covering test: test/cart.test.ts:12 "fits > small sizes"
      Re-check: mootant run src --mutant survived0001"
    `)
  })

  it('gives a mutant without coverage the test files to extend, or a note that no test file reaches its code', () => {
    let uncovered = getMutant('uncovered001')

    expect(formatGithubBody(uncovered)).toMatchInlineSnapshot(`
      "- export let ratio = 2 * 3
      + export let ratio = 2 / 3

      No test file reaches this code yet
      Re-check: mootant run src --mutant uncovered001"
    `)
    expect(
      formatGithubBody({
        ...uncovered,
        testFiles: { 'test/ratio.test.ts': 0, 'test/cart.test.ts': 0 },
      })
        .split('\n')
        .slice(-2),
    ).toStrictEqual([
      'Extend: test/ratio.test.ts, test/cart.test.ts',
      'Re-check: mootant run src --mutant uncovered001',
    ])
  })

  it('gives an error its reason and no test files, or only the re-check command without a reason', () => {
    let errored = getMutant('errored00001')

    expect(formatGithubBody(errored)).toMatchInlineSnapshot(`
      "- return size < limit
      + return true

      Reason: Tries of test/cart.test.ts went missing twice.
      Re-check: mootant run src --mutant errored00001"
    `)
    expect(
      formatGithubBody({ ...errored, message: null })
        .split('\n')
        .slice(-2),
    ).toStrictEqual(['', 'Re-check: mootant run src --mutant errored00001'])
  })

  it('puts the reason of an error on one line, cut to the width of the diff', () => {
    let errored = getMutant('errored00001')
    let [reason] = formatGithubBody({
      ...errored,
      message: `expected\r\n  ${'x'.repeat(200)}`,
    })
      .split('\n')
      .slice(-2)

    expect(reason).toMatch(/^Reason: expected⏎x+…$/u)
    expect(getDisplayWidth(reason!.slice('Reason: '.length))).toBe(156)
  })

  it('gives a re-check command that shows wider than the diff, as many paths or line breaks make it, as the hint to add --mutant with the id', () => {
    let survivor = getMutant('survived0001')
    let fits = `mootant run ${'a'.repeat(122)} --mutant survived0001`
    let wide = `mootant run ${'a'.repeat(123)} --mutant survived0001`
    let breaks = `mootant run '${'a\n'.repeat(65)}' --mutant survived0001`

    expect(getDisplayWidth(fits)).toBe(156)
    expect(
      formatGithubBody({ ...survivor, recheck: fits })
        .split('\n')
        .at(-1),
    ).toBe(`Re-check: ${fits}`)
    expect(
      formatGithubBody({ ...survivor, recheck: wide })
        .split('\n')
        .at(-1),
    ).toBe('Re-check: add --mutant survived0001 to the command of this run')
    expect(getDisplayWidth(breaks)).toBe(101)
    expect(
      formatGithubBody({ ...survivor, recheck: breaks })
        .split('\n')
        .at(-1),
    ).toBe('Re-check: add --mutant survived0001 to the command of this run')
  })

  it('puts the covering test on one line, cut to the width of the diff', () => {
    let survivor = getMutant('survived0001')
    let [covering] = formatGithubBody({
      ...survivor,
      test: { ...survivor.test!, name: `fits\n${'x'.repeat(200)}` },
    })
      .split('\n')
      .slice(-2)

    expect(covering).toMatch(
      /^Covering test: test\/cart\.test\.ts:12 "fits⏎x+…$/u,
    )
    expect(getDisplayWidth(covering!.slice('Covering test: '.length))).toBe(156)
  })

  it('draws the diff as the text report does off a terminal, cut at the same columns', () => {
    let report = createRunReport()
    let lead = `  return ${'a'.repeat(150)} && `
    let wide = {
      ...report.mutants[2]!,
      after: [`${lead}size <= limit`],
      before: [`${lead}size < limit`],
      endColumn: lead.length + 13,
      column: lead.length + 1,
    }
    report.mutants = [wide]
    let text = formatRunTextReport(report, {
      command: 'mootant run src',
      recheck: 'mootant run src',
      style: createTextStyle(),
      verbose: false,
      idLength: 12,
    })
    let diff = text
      .split('\n')
      .filter(line => DIFF_LINE_PATTERN.test(line))
      .map(line => line.slice(4))

    expect(diff).toHaveLength(2)
    expect(diff[0]).toContain('…')
    expect(formatGithubBody(wide).split('\n').slice(0, 2)).toStrictEqual(diff)
  })
})
