import { describe, expect, it } from 'vitest'

import type {
  RunReportMutant,
  RunReport,
} from '../../../types/report/run-report'

import { formatGithubSummary } from '../../../cli/report/format-github-summary'
import { createRunReport } from '../../helpers/create-run-report'

/**
 * Builds a run report whose mutants are copies of the survivor of
 * `createRunReport`, each on its own line.
 *
 * @param count - How many copies.
 * @param fields - Fields of every copy that differ from the survivor.
 * @returns Report with those mutants only.
 */
function createSurvivors(
  count: number,
  fields: Partial<RunReportMutant> = {},
): RunReport {
  let report = createRunReport()
  let survivor = report.mutants[2]!
  report.mutants = Array.from({ length: count }, (_, index) => ({
    ...survivor,
    id: `survived${String(index + 1).padStart(4, '0')}`,
    endLine: index + 1,
    line: index + 1,
    ...fields,
  }))
  return report
}

/**
 * Gets the heading of a summary.
 *
 * @param report - Report of the run.
 * @returns Its first line with text.
 */
function getHeading(report: RunReport): string {
  return formatGithubSummary(report, 'mootant run src').split('\n', 2)[1]!
}

describe('formatGithubSummary', () => {
  it('shows whether the run passed, its score, command and counts, then each mutant to act on as a collapsed diff', () => {
    expect(
      formatGithubSummary(createRunReport(), 'mootant run src --format github'),
    ).toMatchInlineSnapshot(`
      "
      ### Mootant: failed, score 50% (covered 66.67%)

      <p><code>mootant run src --format github</code></p>

      | Killed | Survived | Timeout | No coverage | Error | Time |
      | --: | --: | --: | --: | --: | --: |
      | 1 | 1 | 1 | 1 | 1 | 1.3s |

      <details><summary><code>src/cart.ts:4:10</code> comparison-operator (survived) · <code>size &lt; limit → size &lt;= limit</code></summary>

      \`\`\`diff
      - return size < limit
      + return size <= limit

      Extend: test/cart.test.ts, test/other.test.ts
      Covering test: test/cart.test.ts:12 "fits > small sizes"
      Re-check: mootant run src --mutant survived0001
      \`\`\`

      </details>

      <details><summary><code>src/cart.ts:6:20</code> arithmetic-operator (no coverage) · <code>2 * 3 → 2 / 3</code></summary>

      \`\`\`diff
      - export let ratio = 2 * 3
      + export let ratio = 2 / 3

      No test file reaches this code yet
      Re-check: mootant run src --mutant uncovered001
      \`\`\`

      </details>

      <details><summary><code>src/cart.ts:4:10</code> conditional (error) · <code>size &lt; limit → true</code></summary>

      \`\`\`diff
      - return size < limit
      + return true

      Reason: Tries of test/cart.test.ts went missing twice.
      Re-check: mootant run src --mutant errored00001
      \`\`\`

      </details>

      "
    `)
  })

  it('names the score as the text report does, with the covered score when it differs and the threshold', () => {
    let report = createRunReport()

    expect(getHeading(report)).toBe(
      '### Mootant: failed, score 50% (covered 66.67%)',
    )

    report.summary.threshold = 50
    report.summary.coveredScore = 50
    report.summary.passed = true

    expect(getHeading(report)).toBe(
      '### Mootant: passed, score 50%, threshold 50%',
    )

    report.summary.threshold = 80
    report.summary.coveredScore = null
    report.summary.passed = false

    expect(getHeading(report)).toBe(
      '### Mootant: failed, score 50% (covered none), below threshold 80%',
    )

    report.summary.score = null

    expect(getHeading(report)).toBe('### Mootant: failed, no mutants to score')
  })

  it('counts the errors that failed the run, and shows the column of errored mutants only when there are some', () => {
    let report = createSurvivors(0)
    report.summary.totalErrorMutants = 0
    report.summary.totalErrors = 2

    expect(formatGithubSummary(report, 'mootant run src')).toContain(
      [
        '<p>2 errors failed the run; the log of this step lists them.</p>',
        '',
        '| Killed | Survived | Timeout | No coverage | Time |',
        '| --: | --: | --: | --: | --: |',
        '| 1 | 1 | 1 | 1 | 1.3s |',
      ].join('\n'),
    )

    report.summary.totalErrors = 1

    expect(formatGithubSummary(report, 'mootant run src')).toContain(
      '<p>1 error failed the run;',
    )
  })

  it('shows the first 50 mutants and counts the others', () => {
    let summary = formatGithubSummary(createSurvivors(52), 'mootant run src')

    expect(summary.match(/<details>/gu)).toHaveLength(50)
    expect(summary).toContain('<code>src/cart.ts:50:10</code>')
    expect(summary).not.toContain('<code>src/cart.ts:51:10</code>')
    expect(
      summary.endsWith(
        '<p>And 2 more mutants; the log of this step lists every one.</p>\n\n',
      ),
    ).toBe(true)
    expect(
      formatGithubSummary(createSurvivors(51), 'mootant run src'),
    ).toContain('<p>And 1 more mutant;')
  })

  it('stops before the summary passes what a GitHub comment takes, the command and counts included', () => {
    let survivors = createSurvivors(3, {
      testFiles: { [`test/${'x'.repeat(31 * 1024)}.test.ts`]: 0 },
    })
    let summary = formatGithubSummary(survivors, 'mootant run src')
    let longer = formatGithubSummary(
      survivors,
      `mootant run ${'src/a.ts '.repeat(100)}`,
    )

    expect(summary.match(/<details>/gu)).toHaveLength(2)
    expect(summary).toContain('<p>And 1 more mutant;')
    expect(Buffer.byteLength(summary)).toBeLessThan(65_536)
    expect(longer.match(/<details>/gu)).toHaveLength(1)
    expect(longer).toContain('<p>And 2 more mutants;')
  })

  it('cuts the command to 1,000 columns, so a command line of many paths cannot fill the summary, nor can its re-check commands', () => {
    let command = `mootant run ${'src/feature/a.ts '.repeat(8000)}`
    let report = createSurvivors(3)
    for (let mutant of report.mutants) {
      mutant.recheck = `${command}--mutant ${mutant.id}`
    }
    let summary = formatGithubSummary(report, command)
    let [, , , shown] = summary.split('\n', 4)

    expect(shown).toBe(`<p><code>${command.slice(0, 999)}…</code></p>`)
    expect(summary.match(/<details>/gu)).toHaveLength(3)
    expect(summary).toContain(
      'Re-check: add --mutant survived0003 to the command of this run',
    )
    expect(Buffer.byteLength(summary)).toBeLessThan(65_536)
  })

  it('escapes the command, paths and changes it puts into HTML', () => {
    let report = createSurvivors(1, { file: 'src/<a & "b">.ts' })
    let summary = formatGithubSummary(report, 'mootant run "src/<a>"')

    expect(summary).toContain(
      '<p><code>mootant run &quot;src/&lt;a&gt;&quot;</code></p>',
    )
    expect(summary).toContain(
      '<details><summary><code>src/&lt;a &amp; &quot;b&quot;&gt;.ts:1:10</code> comparison-operator (survived) · <code>size &lt; limit → size &lt;= limit</code></summary>',
    )
  })
})
