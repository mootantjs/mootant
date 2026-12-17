import { describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type {
  RunReportMutant,
  RunReport,
} from '../../../types/report/run-report'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { formatGithubAnnotations } from '../../../cli/report/format-github-annotations'
import { createGitLocator } from '../../../cli/report/create-git-locator'
import { formatGithubBody } from '../../../cli/report/format-github-body'
import { createPriceReport } from '../../helpers/create-price-report'
import { createRunReport } from '../../helpers/create-run-report'

vi.mock(import('../../../cli/report/format-github-body'), { spy: true })

/**
 * Locator of no file, which keeps every position as reports count it.
 */
const KEEP_POSITIONS = createGitLocator([])

/**
 * The line separator, U+2028, which ends a line of JavaScript but not of git.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * Text of `src/a.ts` whose line separator ends line 1 of the report but not of
 * git: line 2 of the report is the rest of line 1 of git, from its column 11,
 * and line 3 of the report is line 2 of git.
 */
const SEPARATED_SOURCE = `let a = '${LINE_SEPARATOR}', b = n > 10\nlet c = n > 20\n`

/**
 * Title of the annotation of a survivor of `comparison-operator`, as a workflow
 * command writes it.
 */
const SURVIVOR_TITLE = 'title=Mootant%3A comparison-operator (survived)'

/**
 * Title the prototype gave a survivor, with its mutator.
 */
const PROTOTYPE_SURVIVOR_TITLE =
  /title=Surviving mutant%3A (?<mutator>[\w-]+) \(\w+\)/u

/**
 * Title the prototype gave a mutant without coverage, with its mutator.
 */
const PROTOTYPE_UNCOVERED_TITLE =
  /title=No test reaches this mutant%3A (?<mutator>[\w-]+) \(\w+\)/u

/**
 * Spaces after the sign of a diff line of the prototype, which kept the
 * indentation the lines share.
 */
const PROTOTYPE_INDENT = /(?<=(?:::|%0A)[+-]) +/gu

/**
 * Builds a run report whose mutants are copies of the survivor of
 * `createRunReport`, on line 4 of `src/cart.ts`.
 *
 * @param mutants - Fields of each copy that differ from the survivor.
 * @returns Report with those mutants only.
 */
function createSurvivors(mutants: Partial<RunReportMutant>[]): RunReport {
  let report = createRunReport()
  let survivor = report.mutants[2]!
  report.mutants = mutants.map((fields, index) => ({
    ...survivor,
    id: `survived${String(index + 1).padStart(4, '0')}`,
    ...fields,
  }))
  return report
}

/**
 * Builds an error diagnostic of the run.
 *
 * @param fields - Fields that differ from an error of the run without a file.
 * @returns The diagnostic.
 */
function createError(fields: Partial<Diagnostic>): Diagnostic {
  return {
    message: 'src/cart.ts could not be instrumented.',
    code: 'instrument-error',
    severity: 'error',
    column: null,
    file: null,
    line: null,
    ...fields,
  }
}

/**
 * Cuts each workflow command before its message.
 *
 * @param commands - Workflow commands.
 * @returns Each command with its properties only.
 */
function getProperties(commands: string[]): string[] {
  return commands.map(command => command.slice(0, command.indexOf('::', 2)))
}

describe('formatGithubAnnotations', () => {
  it('annotates the survivors, then the mutants without coverage, then the errors, each at the part it changes with its diff and notes', () => {
    expect(formatGithubAnnotations(createRunReport(), '', KEEP_POSITIONS))
      .toMatchInlineSnapshot(`
        [
          "::warning file=src/cart.ts,line=4,col=10,endLine=4,endColumn=22,title=Mootant%3A comparison-operator (survived)::- return size < limit%0A+ return size <= limit%0A%0AExtend: test/cart.test.ts, test/other.test.ts%0ACovering test: test/cart.test.ts:12 "fits > small sizes"%0ARe-check: mootant run src --mutant survived0001",
          "::warning file=src/cart.ts,line=6,col=20,endLine=6,endColumn=25,title=Mootant%3A arithmetic-operator (no coverage)::- export let ratio = 2 * 3%0A+ export let ratio = 2 / 3%0A%0ANo test file reaches this code yet%0ARe-check: mootant run src --mutant uncovered001",
          "::error file=src/cart.ts,line=4,col=10,endLine=4,endColumn=22,title=Mootant%3A conditional (error)::- return size < limit%0A+ return true%0A%0AReason: Tries of test/cart.test.ts went missing twice.%0ARe-check: mootant run src --mutant errored00001",
        ]
      `)
  })

  it('annotates nothing when every mutant is killed and nothing failed', () => {
    let report = createRunReport()
    report.mutants = report.mutants.filter(mutant => mutant.status === 'Killed')

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)).toStrictEqual(
      [],
    )
  })

  it('names files from the root of the repository, and leaves the location out for a file outside it', () => {
    let report = createSurvivors([{}, { file: '../shared/a.ts' }])

    expect(
      getProperties(
        formatGithubAnnotations(report, 'packages/app', KEEP_POSITIONS),
      ),
    ).toStrictEqual([
      `::warning file=packages/app/src/cart.ts,line=4,col=10,endLine=4,endColumn=22,${SURVIVOR_TITLE}`,
      `::warning file=packages/shared/a.ts,line=4,col=10,endLine=4,endColumn=22,${SURVIVOR_TITLE}`,
    ])
    expect(
      getProperties(formatGithubAnnotations(report, '', KEEP_POSITIONS)),
    ).toStrictEqual([
      `::warning file=src/cart.ts,line=4,col=10,endLine=4,endColumn=22,${SURVIVOR_TITLE}`,
      `::warning ${SURVIVOR_TITLE}`,
    ])
  })

  it('escapes percent signs and line breaks in the message, and also colons and commas in the properties', () => {
    let report = createSurvivors([
      {
        message: 'Expected 5%, got:\n  6%',
        file: 'src/a,b:c%.ts',
        status: 'Error',
      },
    ])

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)).toStrictEqual([
      '::error file=src/a%2Cb%3Ac%25.ts,line=4,col=10,endLine=4,endColumn=22,title=Mootant%3A comparison-operator (error)::- return size < limit%0A+ return size <= limit%0A%0AReason: Expected 5%25, got:⏎6%25%0ARe-check: mootant run src --mutant survived0001',
    ])
  })

  it('points at the part a removal changes, with columns only when it is on one line', () => {
    let report = createSurvivors([
      {
        focus: {
          original: 'b: 2',
          replacement: '',
          column: 3,
          start: 0,
          line: 3,
          end: 4,
        },
        endColumn: 7,
        endLine: 3,
        column: 7,
        line: 2,
      },
      {
        focus: {
          original: 'c: {\n    x: 1\n  }',
          replacement: '',
          column: 3,
          start: 0,
          line: 7,
          end: 16,
        },
        endColumn: 4,
        endLine: 9,
        column: 7,
        line: 6,
      },
      { endColumn: 2, endLine: 12, column: 3, line: 10 },
    ])

    expect(
      getProperties(formatGithubAnnotations(report, '', KEEP_POSITIONS)),
    ).toStrictEqual([
      `::warning file=src/cart.ts,line=3,col=3,endLine=3,endColumn=7,${SURVIVOR_TITLE}`,
      `::warning file=src/cart.ts,line=7,endLine=9,${SURVIVOR_TITLE}`,
      `::warning file=src/cart.ts,line=10,endLine=12,${SURVIVOR_TITLE}`,
    ])
  })

  it('stops at 10 warnings and 10 errors, and tells in a notice how many were left out', () => {
    let survivors = Array.from({ length: 11 }, (_, index) => ({
      endLine: index + 1,
      line: index + 1,
    }))
    let errors = survivors.map(fields => ({
      ...fields,
      status: 'Error' as const,
    }))
    let warnings = formatGithubAnnotations(
      createSurvivors(survivors),
      '',
      KEEP_POSITIONS,
    )
    let both = formatGithubAnnotations(
      createSurvivors([...survivors, ...errors]),
      '',
      KEEP_POSITIONS,
    )

    expect(warnings).toHaveLength(11)
    expect(warnings.at(-1)).toBe(
      '::notice title=Mootant::1 more annotation left out, since GitHub shows 10 warnings and 10 errors a step; the log of this step has them all.',
    )
    expect(
      both.map(command => command.slice(0, command.indexOf(' '))),
    ).toStrictEqual([
      ...Array.from({ length: 10 }, () => '::warning'),
      ...Array.from({ length: 10 }, () => '::error'),
      '::notice',
    ])
    expect(getProperties(both).slice(9, 11)).toStrictEqual([
      `::warning file=src/cart.ts,line=10,col=10,endLine=10,endColumn=22,${SURVIVOR_TITLE}`,
      '::error file=src/cart.ts,line=1,col=10,endLine=1,endColumn=22,title=Mootant%3A comparison-operator (error)',
    ])
    expect(both.at(-1)).toMatch(/^::notice title=Mootant::2 more annotations /u)
  })

  it('builds the diff of no mutant past the most annotations of its level', () => {
    let survivors = Array.from({ length: 25 }, (_, index) => ({
      endLine: index + 1,
      line: index + 1,
    }))

    let commands = formatGithubAnnotations(
      createSurvivors(survivors),
      '',
      KEEP_POSITIONS,
    )

    expect(commands).toHaveLength(11)
    expect(formatGithubBody).toHaveBeenCalledTimes(10)
  })

  it('puts an error first when the score is below the threshold', () => {
    let report = createRunReport()
    report.summary.threshold = 80

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)[0]).toBe(
      '::error title=Mootant::Mutation score 50%25 is below the threshold of 80%25.',
    )

    report.summary.threshold = 50

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)[0]).toMatch(
      /^::warning /u,
    )

    report.summary.threshold = 80
    report.summary.score = null

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)[0]).toMatch(
      /^::warning /u,
    )
  })

  it('annotates each error of the run at its file, line and column when it has them, and skips its warnings', () => {
    let report = createSurvivors([])
    report.diagnostics = [
      createError({ file: 'src/cart.ts', column: 5, line: 3 }),
      createError({ file: 'src/cart.ts', column: 5 }),
      createError({ file: 'src/cart.ts', line: 3 }),
      createError({ file: '../outside.ts', column: 1, line: 1 }),
      createError({
        message: 'Tests of test/cart.test.ts stopped early.',
        code: 'tests-stopped-early',
      }),
      createError({ severity: 'warning', file: 'src/cart.ts' }),
    ]

    expect(formatGithubAnnotations(report, '', KEEP_POSITIONS)).toStrictEqual([
      '::error file=src/cart.ts,line=3,col=5,title=Mootant%3A instrument-error::src/cart.ts could not be instrumented.',
      '::error file=src/cart.ts,title=Mootant%3A instrument-error::src/cart.ts could not be instrumented.',
      '::error file=src/cart.ts,line=3,title=Mootant%3A instrument-error::src/cart.ts could not be instrumented.',
      '::error title=Mootant%3A instrument-error::src/cart.ts could not be instrumented.',
      '::error title=Mootant%3A tests-stopped-early::Tests of test/cart.test.ts stopped early.',
    ])
  })

  it('counts lines as git does, which GitHub shows', () => {
    let report = createSurvivors([
      { file: 'src/a.ts', endColumn: 15, endLine: 3, column: 9, line: 3 },
      { file: 'src/a.ts', endColumn: 14, endLine: 2, column: 8, line: 2 },
    ])
    report.diagnostics = [createError({ file: 'src/a.ts', column: 8, line: 2 })]
    let locate = createGitLocator([
      { source: SEPARATED_SOURCE, file: 'src/a.ts' },
    ])

    expect(
      getProperties(formatGithubAnnotations(report, '', locate)),
    ).toStrictEqual([
      '::error file=src/a.ts,line=1,col=18,title=Mootant%3A instrument-error',
      `::warning file=src/a.ts,line=1,col=18,endLine=1,endColumn=24,${SURVIVOR_TITLE}`,
      `::warning file=src/a.ts,line=2,col=9,endLine=2,endColumn=15,${SURVIVOR_TITLE}`,
    ])
  })

  it('matches the prototype of the analysis but for the intended changes', async () => {
    let prototype = await readFile(
      path.join(
        import.meta.dirname,
        '../../fixtures/github/prototype-annotations.txt',
      ),
      'utf8',
    )
    let expected = prototype
      .trimEnd()
      .split('\n')
      .map(command =>
        command
          .replace(
            PROTOTYPE_SURVIVOR_TITLE,
            'title=Mootant%3A $<mutator> (survived)',
          )
          .replace(
            PROTOTYPE_UNCOVERED_TITLE,
            'title=Mootant%3A $<mutator> (no coverage)',
          )
          .replace('line=13,col=19,endLine=13,', '$&endColumn=30,')
          .replace('line=14,col=12,endLine=14,', '$&endColumn=13,')
          .replaceAll(PROTOTYPE_INDENT, ' ')
          .replace('Re-check: npx mootant', 'Re-check: mootant'),
      )

    expect(
      formatGithubAnnotations(createPriceReport(), '', KEEP_POSITIONS),
    ).toStrictEqual(expected)
  })
})
