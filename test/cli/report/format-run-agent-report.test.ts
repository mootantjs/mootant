import { describe, expect, it } from 'vitest'

import type {
  RunReportMutant,
  RunReport,
} from '../../../types/report/run-report'

import { formatRunAgentReport } from '../../../cli/report/format-run-agent-report'
import { createRunReport } from '../../helpers/create-run-report'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * Builds a run report whose mutants are copies of the survivor of
 * `createRunReport`.
 *
 * @param mutants - Fields of each copy that differ from the survivor.
 * @returns Report with those mutants only.
 */
function createSurvivors(mutants: Partial<RunReportMutant>[]): RunReport {
  let report = createRunReport()
  let survivor = report.mutants[2]!
  report.mutants = mutants.map((fields, index) => ({
    ...survivor,
    id: `survived000${index + 1}`,
    ...fields,
  }))
  return report
}

/**
 * Gets the rows of the mutants of a formatted report, after its first empty
 * line.
 *
 * @param text - Formatted report.
 * @returns Lines from the first file on.
 */
function getRows(text: string): string[] {
  let lines = text.split('\n')
  return lines.slice(lines.indexOf('') + 1)
}

/**
 * Formats a run report of `mootant run src` for agents.
 *
 * @param report - Report to format.
 * @returns Text of the report.
 */
function format(report: RunReport): string {
  return formatRunAgentReport(report, { recheck: 'mootant run src' })
}

describe('formatRunAgentReport', () => {
  it('prints the settings and counts, the recheck command, a legend, the diagnostics and every listed mutant', () => {
    expect(format(createRunReport())).toMatchInlineSnapshot(`
      "mootant run · vitest 5.0.4 · preset recommended · mode fast, 1 batch verdict may be false · score 50% (covered 66.67%) · Killed 1 Timeout 1 Survived 1 NoCoverage 1 Error 1 · Ignored 1 CompileError 1 · passed false
      recheck: mootant run src --format agent --all --mutant <id>
      legend: @ declaration around the rows below; <line>|<source>; id line:col mutator status [tests=N]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space); ! message; extend = test files to add a test to, for Survived and NoCoverage rows; near = covering test to start from, for Survived rows; each holds for those rows below in the file until replaced
      warning: pool "threads" changed to "forks". [config-overridden]

      src/cart.ts
      @ top level
        killed000001 1:19 string-literal Killed in test/cart.test.ts (batch)
        timeout00001 2:20 number-literal Timeout in test/limit.test.ts
      4|  return size < limit
        survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit
          extend: test/cart.test.ts, test/other.test.ts
          near: test/cart.test.ts:12 "fits > small sizes"
        errored00001 4:10 conditional Error  size < limit → true
          ! Tries of test/cart.test.ts went missing twice.
      6|export let ratio = 2 * 3
        uncovered001 6:20 arithmetic-operator NoCoverage  2 * 3 → 2 / 3
          extend: none
      8|export let scale = 4 - 1
        ignored00001 8:20 arithmetic-operator Ignored  4 - 1 → 4 + 1 · shown elsewhere
      9|export let half = (size?: number) => (size !== undefined ? size / 2 : 0)
        compile00001 9:39 conditional CompileError  size !== undefined → true
          ! TS18048: 'size' is possibly 'undefined'."
    `)
  })

  it('leaves the recheck command and the legend out without listed mutants', () => {
    let report = createRunReport(false)
    report.mutants = []

    expect(format(report).split('\n').slice(1)).toStrictEqual([
      'warning: pool "threads" changed to "forks". [config-overridden]',
    ])
  })

  it('names the runner without its version, parallel units, the --since revision, the threshold and a passing run', () => {
    let report = createRunReport()
    Object.assign(report, {
      since: { base: 'abc123', ref: 'main' },
      runnerVersion: null,
      parallelUnits: true,
      mode: 'isolated',
    })
    Object.assign(report.summary, {
      totalBatch: null,
      threshold: 40,
      passed: true,
    })

    expect(format(report).split('\n', 1)[0]).toMatchInlineSnapshot(
      `"mootant run · vitest · preset recommended · mode isolated with parallel units · since main · score 50% (covered 66.67%) · threshold 40% · Killed 1 Timeout 1 Survived 1 NoCoverage 1 Error 1 · Ignored 1 CompileError 1 · passed true"`,
    )
  })

  it('names parallel units before the batch verdicts that may be false', () => {
    let report = createRunReport()
    report.parallelUnits = true

    expect(format(report).split('\n', 1)[0]).toContain(
      ' · mode fast with parallel units, 1 batch verdict may be false · ',
    )
  })

  it('writes a score that is missing and a covered score that is missing, and no batch note without batch verdicts', () => {
    let report = createRunReport()
    Object.assign(report.summary, { coveredScore: null, totalBatch: 0 })

    expect(format(report).split('\n', 1)[0]).toContain(
      'mode fast · score 50% (covered none) ·',
    )

    report.summary.score = null

    expect(format(report).split('\n', 1)[0]).toContain(' · score none · ')
  })

  it('names the declaration around the rows and prints the test files and covering test only when they change', () => {
    let report = createSurvivors([
      { scope: 'fits' },
      { scope: 'fits' },
      {
        test: {
          name: 'other "fits"\n  again',
          file: 'test/other.test.ts',
          line: null,
        },
        testFiles: { 'test/other.test.ts': 1 },
        scope: 'fits.inner',
      },
      { testFiles: {}, test: null, tests: 0 },
      { file: 'src/size.ts' },
    ])
    report.mutants.splice(1, 0, {
      ...createRunReport().mutants[0]!,
      column: 10,
      line: 4,
    })

    expect(getRows(format(report))).toMatchInlineSnapshot(`
      [
        "src/cart.ts",
        "@ fits",
        "4|  return size < limit",
        "  survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/cart.test.ts, test/other.test.ts",
        "    near: test/cart.test.ts:12 "fits > small sizes"",
        "@ top level",
        "  killed000001 4:10 string-literal Killed in test/cart.test.ts (batch)",
        "@ fits",
        "4|  return size < limit",
        "  survived0002 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "@ fits.inner",
        "4|  return size < limit",
        "  survived0003 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/other.test.ts",
        "    near: test/other.test.ts "other \\"fits\\"⏎again"",
        "@ top level",
        "4|  return size < limit",
        "  survived0004 4:10 comparison-operator Survived tests=0  size < limit → size <= limit",
        "    extend: none",
        "    near: none",
        "",
        "src/size.ts",
        "@ top level",
        "4|  return size < limit",
        "  survived0005 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/cart.test.ts, test/other.test.ts",
        "    near: test/cart.test.ts:12 "fits > small sizes"",
      ]
    `)
  })

  it('prints the source line of a focus below the first line of the change', () => {
    let report = createSurvivors([
      {
        focus: {
          original: 'role="search"',
          replacement: '',
          column: 5,
          start: 32,
          line: 3,
          end: 45,
        },
        original:
          '<form\n    role="search"\n    title="x"\n  >\n    <p>One</p>\n  </form>',
        replacement:
          '<form\n    \n    title="x"\n  >\n    <p>One</p>\n  </form>',
        before: ['    role="search"'],
        after: [' '.repeat(4)],
        mutator: 'acme/strip',
        file: 'src/view.tsx',
        endColumn: 10,
        scope: 'view',
        endLine: 7,
        column: 3,
        start: 22,
        line: 2,
        end: 88,
      },
    ])

    expect(getRows(format(report))).toStrictEqual([
      'src/view.tsx',
      '@ view',
      '3|    role="search"',
      '  survived0001 3:5 acme/strip Survived tests=2  role="search" → ∅',
      '    extend: test/cart.test.ts, test/other.test.ts',
      '    near: test/cart.test.ts:12 "fits > small sizes"',
    ])
  })

  it('lists the rows of each file by the position they show, as the text format does', () => {
    let report = createSurvivors([
      {
        focus: {
          original: 'role="search"',
          replacement: '',
          column: 5,
          start: 32,
          line: 3,
          end: 45,
        },
        original: '<form\n    role="search"\n  />',
        replacement: '<form\n    \n  />',
        before: ['    role="search"'],
        after: [' '.repeat(4)],
        mutator: 'jsx-element',
        file: 'src/view.tsx',
        endColumn: 5,
        endLine: 4,
        column: 3,
        start: 22,
        line: 2,
        end: 50,
      },
      {
        file: 'src/view.tsx',
        before: ['  <form'],
        mutator: 'acme/tag',
        replacement: 'div',
        after: ['  <div'],
        original: 'form',
        endColumn: 8,
        column: 4,
        start: 23,
        line: 2,
        end: 27,
      },
    ])

    expect(getRows(format(report))).toStrictEqual([
      'src/view.tsx',
      '@ top level',
      '2|  <form',
      '  survived0002 2:4 acme/tag Survived tests=2  form → div',
      '    extend: test/cart.test.ts, test/other.test.ts',
      '    near: test/cart.test.ts:12 "fits > small sizes"',
      '3|    role="search"',
      '  survived0001 3:5 jsx-element Survived tests=2  role="search" → ∅',
    ])
  })

  it('leaves out the test files of a mutant without coverage when the survivor above named them', () => {
    let report = createRunReport(false)
    let [survivor, , uncovered] = report.mutants
    uncovered!.testFiles = { ...survivor!.testFiles }
    report.mutants = [survivor!, uncovered!]

    expect(getRows(format(report))).toMatchInlineSnapshot(`
      [
        "src/cart.ts",
        "@ top level",
        "4|  return size < limit",
        "  survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/cart.test.ts, test/other.test.ts",
        "    near: test/cart.test.ts:12 "fits > small sizes"",
        "6|export let ratio = 2 * 3",
        "  uncovered001 6:20 arithmetic-operator NoCoverage  2 * 3 → 2 / 3",
      ]
    `)
  })

  it('prints no test files or covering test above the first row of a file that has none', () => {
    let report = createRunReport(false)
    let [survivor, , uncovered] = report.mutants
    report.mutants = [
      survivor!,
      { ...uncovered!, file: 'src/size.ts' },
      {
        ...survivor!,
        id: 'survived0002',
        file: 'src/tax.ts',
        testFiles: {},
        test: null,
      },
    ]

    expect(getRows(format(report))).toMatchInlineSnapshot(`
      [
        "src/cart.ts",
        "@ top level",
        "4|  return size < limit",
        "  survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/cart.test.ts, test/other.test.ts",
        "    near: test/cart.test.ts:12 "fits > small sizes"",
        "",
        "src/size.ts",
        "@ top level",
        "6|export let ratio = 2 * 3",
        "  uncovered001 6:20 arithmetic-operator NoCoverage  2 * 3 → 2 / 3",
        "",
        "src/tax.ts",
        "@ top level",
        "4|  return size < limit",
        "  survived0002 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
      ]
    `)
  })

  it('writes a killed mutant without the file that killed it, and reasons and messages on one line', () => {
    let report = createRunReport()
    report.mutants[0]!.killedIn = null
    report.mutants[3]!.message = 'Tries of test/cart.test.ts\nwent missing.'
    report.mutants[5]!.reason = 'shown\r\nelsewhere'
    report.mutants = report.mutants.slice(0, 6)

    expect(getRows(format(report))).toMatchInlineSnapshot(`
      [
        "src/cart.ts",
        "@ top level",
        "  killed000001 1:19 string-literal Killed (batch)",
        "  timeout00001 2:20 number-literal Timeout in test/limit.test.ts",
        "4|  return size < limit",
        "  survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit",
        "    extend: test/cart.test.ts, test/other.test.ts",
        "    near: test/cart.test.ts:12 "fits > small sizes"",
        "  errored00001 4:10 conditional Error  size < limit → true",
        "    ! Tries of test/cart.test.ts⏎went missing.",
        "6|export let ratio = 2 * 3",
        "  uncovered001 6:20 arithmetic-operator NoCoverage  2 * 3 → 2 / 3",
        "    extend: none",
        "8|export let scale = 4 - 1",
        "  ignored00001 8:20 arithmetic-operator Ignored  4 - 1 → 4 + 1 · shown⏎elsewhere",
      ]
    `)
  })

  it('marks the line breaks of every field, so that each line stays one record', () => {
    let report = createRunReport()
    let [killed, , survivor] = report.mutants
    Object.assign(report.diagnostics[0]!, {
      message: 'pool "threads" changed\n  to "forks".',
      file: 'vitest\nconfig.ts',
    })
    killed!.killedIn = 'test/cart\r\ntest.ts'
    let testFile = `test/size${LINE_SEPARATOR}test.ts`
    Object.assign(survivor!, {
      test: { name: 'fits\nagain', file: testFile, line: 3 },
      testFiles: { [testFile]: 1 },
      scope: 'Size.small\nsize',
    })
    report.mutants = report.mutants
      .slice(0, 3)
      .map(mutant => ({ ...mutant, file: 'src/new\nline.ts' }))

    expect(
      formatRunAgentReport(report, { recheck: 'mootant run src/new\nline.ts' }),
    ).toMatchInlineSnapshot(`
      "mootant run · vitest 5.0.4 · preset recommended · mode fast, 1 batch verdict may be false · score 50% (covered 66.67%) · Killed 1 Timeout 1 Survived 1 NoCoverage 1 Error 1 · Ignored 1 CompileError 1 · passed false
      recheck: mootant run src/new⏎line.ts --format agent --all --mutant <id>
      legend: @ declaration around the rows below; <line>|<source>; id line:col mutator status [tests=N]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space); ! message; extend = test files to add a test to, for Survived and NoCoverage rows; near = covering test to start from, for Survived rows; each holds for those rows below in the file until replaced
      warning: vitest⏎config.ts: pool "threads" changed⏎to "forks". [config-overridden]

      src/new⏎line.ts
      @ top level
        killed000001 1:19 string-literal Killed in test/cart⏎test.ts (batch)
        timeout00001 2:20 number-literal Timeout in test/limit.test.ts
      @ Size.small⏎size
      4|  return size < limit
        survived0001 4:10 comparison-operator Survived tests=2  size < limit → size <= limit
          extend: test/size⏎test.ts
          near: test/size⏎test.ts:3 "fits⏎again""
    `)
  })

  it('prints more lines than a call takes arguments', () => {
    let report = createRunReport()
    let [killed] = report.mutants
    report.mutants = Array.from({ length: 50_000 }, (_, index) => ({
      ...killed!,
      file: `${index}.ts`,
    }))

    expect(format(report).split('\n')).toHaveLength(4 + 50_000 * 4)
  })
})
