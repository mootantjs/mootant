import { describe, expect, it } from 'vitest'

import { createListReportSkipped } from '../../helpers/create-list-report-skipped'
import { createListReportMutant } from '../../helpers/create-list-report-mutant'
import { formatAgentReport } from '../../../cli/report/format-agent-report'
import { createListReport } from '../../helpers/create-list-report'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

describe('formatAgentReport', () => {
  it('prints the preset and counts, a legend, the diagnostics and the mutants by file', () => {
    let report = createListReport(
      [
        createListReportMutant({ scope: 'unit' }),
        createListReportMutant({
          before: ['export let scale = 4 - 1'],
          after: ['export let scale = 4 + 1'],
          mutator: 'arithmetic-operator',
          reason: 'shown elsewhere',
          replacement: '4 + 1',
          id: 'ignored00001',
          status: 'Ignored',
          original: '4 - 1',
          column: 20,
          line: 8,
        }),
      ],
      { totalWarnings: 1, totalMutants: 2, totalIgnored: 1 },
    )
    report.diagnostics = [
      {
        message:
          'Skipped notes.md: not a JavaScript or TypeScript source file.',
        code: 'skipped-path',
        severity: 'warning',
        column: null,
        file: null,
        line: null,
      },
    ]

    expect(formatAgentReport(report)).toMatchInlineSnapshot(`
      "mootant list · preset recommended · 2 mutants in 1 file, 1 ignored
      legend: @ declaration around the rows below; <line>|<source>; id line:col mutator [Ignored]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space)
      warning: Skipped notes.md: not a JavaScript or TypeScript source file. [skipped-path]

      example.ts
      @ unit
      1|let unit = 'cm'
        000000000001 1:12 string-literal  'cm' → ''
      @ top level
      8|export let scale = 4 - 1
        ignored00001 8:20 arithmetic-operator Ignored  4 - 1 → 4 + 1 · shown elsewhere"
    `)
  })

  it('ends with the skipped candidates, naming the mutant a candidate is left to when it is listed', () => {
    let report = createListReport([createListReportMutant()], {
      skippedByCategory: {
        equivalent: 1,
        duplicate: 0,
        subsumed: 2,
        timeout: 0,
        invalid: 0,
        owned: 0,
        noise: 0,
      },
      totalSkipped: 3,
    })
    report.since = { base: 'abc123', ref: 'main' }
    report.skipped = [
      createListReportSkipped(),
      createListReportSkipped({
        by: { mutator: 'comparison-operator', column: 5, id: null, line: 1 },
        reason: 'as comparison-operator does',
        replacement: 'a !== null',
        rule: 'negated-equality',
        mutator: 'conditional',
        category: 'subsumed',
        heuristic: false,
      }),
      createListReportSkipped({
        focus: {
          replacement: '',
          original: 'cm',
          column: 13,
          start: 12,
          line: 1,
          end: 14,
        },
        by: {
          mutator: 'string-literal',
          id: '000000000001',
          column: 12,
          line: 1,
        },
        reason: 'left to\nstring-literal',
        mutator: 'string-content',
        rule: 'emptied-string',
        category: 'subsumed',
        file: 'other.ts',
        heuristic: false,
      }),
    ]

    expect(formatAgentReport(report)).toMatchInlineSnapshot(`
      "mootant list · preset recommended · 1 mutant in 1 file, 3 skipped · since main
      legend: @ declaration around the rows below; <line>|<source>; id line:col mutator [Ignored]  original → replacement [· reason] (∅ empty, ⏎ line break, ␣ leading or trailing space)

      example.ts
      @ top level
      1|let unit = 'cm'
        000000000001 1:12 string-literal  'cm' → ''

      skipped: line:col mutator category/rule [heuristic] [by id]  original → replacement · reason (∅ empty, ⏎ line break, ␣ leading or trailing space)

      example.ts
        1:5 comparison-operator equivalent/proven-comparison heuristic  a === null → false · the type hints prove the comparison is always false
        1:5 conditional subsumed/negated-equality  a === null → a !== null · as comparison-operator does

      other.ts
        1:13 string-content subsumed/emptied-string by 000000000001  cm → ∅ · left to⏎string-literal"
    `)
  })

  it('counts skipped candidates without listing any when there are none', () => {
    let report = createListReport([], {
      skippedByCategory: {
        equivalent: 0,
        duplicate: 0,
        subsumed: 0,
        timeout: 0,
        invalid: 0,
        owned: 0,
        noise: 0,
      },
      totalMutants: 0,
      totalSkipped: 0,
      totalFiles: 0,
    })
    report.skipped = []

    expect(formatAgentReport(report)).toBe(
      'mootant list · preset recommended · 0 mutants in 0 files, 0 skipped',
    )
  })

  it('marks the line breaks of every field, so that each line stays one record', () => {
    let report = createListReport([
      createListReportMutant({
        reason: 'shown\n  elsewhere',
        scope: "Example['a\nb']",
        file: 'src/new\nline.ts',
        status: 'Ignored',
      }),
    ])
    report.diagnostics = [
      {
        message: 'Unknown mutator "x"\r\nin the config.',
        file: `mootant${LINE_SEPARATOR}config.ts`,
        code: 'unknown-mutator',
        severity: 'warning',
        column: null,
        line: 2,
      },
    ]

    expect(formatAgentReport(report).split('\n').slice(2)).toStrictEqual([
      'warning: mootant⏎config.ts:2: Unknown mutator "x"⏎in the config. [unknown-mutator]',
      '',
      'src/new⏎line.ts',
      "@ Example['a⏎b']",
      "1|let unit = 'cm'",
      "  000000000001 1:12 string-literal Ignored  'cm' → '' · shown⏎elsewhere",
    ])
  })

  it('prints more lines than a call takes arguments', () => {
    let mutant = createListReportMutant()
    let candidate = createListReportSkipped()
    let report = createListReport(
      Array.from({ length: 40_000 }, (_, index) => ({
        ...mutant,
        file: `${index}.ts`,
      })),
    )
    report.skipped = Array.from({ length: 70_000 }, (_, index) => ({
      ...candidate,
      file: `${index}.ts`,
    }))

    expect(formatAgentReport(report).split('\n')).toHaveLength(
      2 + 40_000 * 5 + 2 + 70_000 * 3,
    )
  })
})
