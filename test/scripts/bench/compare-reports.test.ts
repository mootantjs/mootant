import { describe, expect, it } from 'vitest'

import type { BenchReport } from '../../../scripts/bench/types/bench-report'

import { compareReports } from '../../../scripts/bench/compare-reports'
import { createBenchSample } from '../../helpers/create-bench-sample'

/**
 * Creates a report of mutants of one mutator.
 *
 * @param ids - Ids of the mutants.
 * @returns The mutants under these ids, without runs.
 */
function createReport(...ids: string[]): BenchReport {
  let [mutant] = createBenchSample().mutants.values()
  return {
    mutants: new Map(ids.map(id => [id, mutant!])),
    runs: 'none',
  }
}

describe('compareReports', () => {
  it('finds nothing when only times, sizes and memory differ', () => {
    expect(
      compareReports(
        createBenchSample(),
        createBenchSample({ memory: 1, stdout: 1, ms: 1 }),
      ),
    ).toStrictEqual([])
  })

  it('finds another cause behind the same status', () => {
    expect(
      compareReports(
        createBenchSample(),
        createBenchSample({ mutant: { verdict: 'Killed, load-error' } }),
      ),
    ).toStrictEqual([
      'comparison-operator a1b2c3 at src/price.js:2:10: Killed, assertion, test/price.test.js → Killed, load-error',
    ])
  })

  it('finds other test runs behind the same verdicts', () => {
    expect(
      compareReports(createBenchSample(), createBenchSample({ runs: 'none' })),
    ).toStrictEqual(['test runs: dry 1, isolated 1 → none'])
  })

  it('counts removed and added mutants by mutator', () => {
    expect(
      compareReports(createReport('a', 'b', 'c'), createReport('c', 'd')),
    ).toStrictEqual([
      expect.stringMatching(
        /^comparison-operator: 2 removed \([\da-f]{12}\)$/u,
      ),
      expect.stringMatching(/^comparison-operator: 1 added \([\da-f]{12}\)$/u),
    ])
  })

  it('tells the verdicts of added mutants apart', () => {
    let base = createReport('a')
    let [mutant] = base.mutants.values()
    let [killed, broken] = ['Killed, assertion', 'Killed, load-error'].map(
      verdict =>
        compareReports(base, {
          mutants: new Map([...base.mutants, ['b', { ...mutant!, verdict }]]),
          runs: 'none',
        }),
    )

    expect(killed).toHaveLength(1)
    expect(broken).toHaveLength(1)
    expect(broken).not.toStrictEqual(killed)
  })

  it('tells other mutants of the same number apart', () => {
    let base = createReport('a')
    let [first] = compareReports(base, createReport('a', 'b', 'c'))
    let [second] = compareReports(base, createReport('a', 'b', 'd'))
    let [reordered] = compareReports(base, createReport('c', 'b', 'a'))

    expect(second).not.toBe(first)
    expect(reordered).toBe(first)
  })
})
