import { describe, expect, it } from 'vitest'

import { readReport } from '../../../scripts/bench/read-report'

/**
 * Mutant as `mootant run --json --all --verbose` reports it.
 */
const MUTANT = {
  killedBy: { file: 'test/price.test.js', name: 'waives delivery', line: 6 },
  killedIn: 'test/price.test.js',
  mutator: 'comparison-operator',
  file: 'src/price.js',
  cause: 'assertion',
  status: 'Killed',
  id: 'a1b2c3',
  duration: 12,
  column: 10,
  line: 2,
}

describe('readReport', () => {
  it('reads verdicts with their evidence and the test runs', () => {
    let { mutants, runs } = readReport(
      JSON.stringify({
        summary: { runs: { isolated: 3, dry: 1 }, totalCached: null },
        mutants: [MUTANT],
        command: 'run',
        runner: 'jest',
      }),
    )

    expect(runs).toBe('jest: dry 1, isolated 3')
    expect([...mutants]).toStrictEqual([
      [
        'a1b2c3',
        {
          verdict: 'Killed, assertion, test/price.test.js, waives delivery:6',
          mutator: 'comparison-operator',
          place: 'src/price.js:2:10',
          status: 'Killed',
        },
      ],
    ])
  })

  it('leaves out the line of a test when the test runner gives none', () => {
    let killedBy = { ...MUTANT.killedBy, line: null }
    let { mutants } = readReport(
      JSON.stringify({ mutants: [{ ...MUTANT, killedBy }] }),
    )

    expect(mutants.get(MUTANT.id)!.verdict).toBe(
      'Killed, assertion, test/price.test.js, waives delivery',
    )
  })

  it('reads a list, which has no evidence and no runs', () => {
    let { mutator, column, file, line, id } = MUTANT
    let { mutants, runs } = readReport(
      JSON.stringify({
        mutants: [{ status: 'Pending', mutator, column, file, line, id }],
        summary: { totalMutants: 1 },
        command: 'list',
      }),
    )

    expect(runs).toBe('none')
    expect(mutants.get(id)!.verdict).toBe('Pending')
  })

  it('counts the mutants from the cache as well', () => {
    let { runs } = readReport(
      JSON.stringify({
        summary: { totalCached: 1, runs: {} },
        mutants: [MUTANT],
        runner: 'vitest',
        command: 'run',
      }),
    )

    expect(runs).toBe('vitest: cached 1')
  })

  it('takes the test file from the test when the verdict names none', () => {
    let { mutants } = readReport(
      JSON.stringify({ mutants: [{ ...MUTANT, killedIn: null }] }),
    )

    expect(mutants.get(MUTANT.id)!.verdict).toBe(
      'Killed, assertion, test/price.test.js, waives delivery:6',
    )
  })

  it('rejects a run without the number of test runs', () => {
    expect(() =>
      readReport(
        JSON.stringify({
          summary: { totalCached: 1 },
          mutants: [MUTANT],
          command: 'run',
          runner: 'jest',
        }),
      ),
    ).toThrow('The report has no test runs.')
  })

  it('rejects a report cut off in the middle', () => {
    let text = JSON.stringify({ mutants: [MUTANT] })

    expect(() => readReport(text.slice(0, -10))).toThrow(SyntaxError)
  })

  it.each([
    { name: 'an empty list of mutants', report: { mutants: [] } },
    { name: 'no list of mutants', report: {} },
  ])('rejects $name', ({ report }) => {
    expect(() => readReport(JSON.stringify(report))).toThrow(
      'The report has no mutants.',
    )
  })

  it.each([
    { mutants: [{ ...MUTANT, id: undefined }], name: 'no id' },
    { name: 'the id of another one', mutants: [MUTANT, MUTANT] },
  ])('rejects a mutant with $name', ({ mutants }) => {
    expect(() => readReport(JSON.stringify({ mutants }))).toThrow(
      'No id of its own for comparison-operator at src/price.js:2:10.',
    )
  })
})
