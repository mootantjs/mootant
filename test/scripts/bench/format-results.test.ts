import { describe, expect, it } from 'vitest'

import type { ScenarioResult } from '../../../scripts/bench/types/scenario-result'
import type { Sample } from '../../../scripts/bench/types/sample'

import { formatResults } from '../../../scripts/bench/format-results'
import { createBenchSample } from '../../helpers/create-bench-sample'

/**
 * Formats one scenario.
 *
 * @param base - Fields of the runs of the base.
 * @param head - Fields of the runs of the head.
 * @param differences - Differences between the reports.
 * @returns Lines of the report.
 */
function formatScenario(
  base: Partial<Sample>[],
  head: Partial<Sample>[],
  differences: string[] = [],
): string[] {
  let pairs = base.map((fields, index): ScenarioResult['pairs'][number] => ({
    head: createBenchSample(head[index]),
    order: index % 2 === 0 ? 'AB' : 'BA',
    base: createBenchSample(fields),
  }))
  return formatResults(
    [{ name: 'list core', problem: null, differences, pairs }],
    { base: 'b'.repeat(40), head: 'a'.repeat(40) },
    'Node v26',
  ).split('\n')
}

describe('formatResults', () => {
  it('shows the commits, the machine and every pair', () => {
    let lines = formatScenario(
      [{ ms: 1000 }, { ms: 1100 }, { ms: 1200 }],
      [{ ms: 990 }, { ms: 1100 }, { ms: 1260 }],
    )

    expect(lines).toContain(`- Base: \`${'b'.repeat(40)}\``)
    expect(lines).toContain(`- Head: \`${'a'.repeat(40)}\``)
    expect(lines).toContain('- Node v26')
    expect(lines).toContain(
      '| list core | 1,100 [1,000–1,200] | 1,100 [990–1,260] | +0.0%, +0 ms | 1 of 3 | AB 0.99, BA 1.00, AB 1.05 |  |',
    )
  })

  it('shows one value for what both builds share', () => {
    let lines = formatScenario([{}], [{}])

    expect(lines).toContain(
      '| list core | 1 Killed | dry 1, isolated 1 | 7,749 | 7,749 | 73 | 73 |',
    )
    expect(lines).toContain('None: the same mutants, verdicts and test runs.')
  })

  it('marks a slower head', () => {
    let base = Array.from({ length: 7 }, () => ({ ms: 100 }))
    let head = Array.from({ length: 7 }, () => ({ ms: 250 }))

    expect(formatScenario(base, head).join('\n')).toContain(
      '| +150.0%, +150 ms | 7 of 7 | AB 2.50, BA 2.50, AB 2.50, BA 2.50, AB 2.50, BA 2.50, AB 2.50 | **slower** |',
    )
  })

  it('does not pass fewer mutants off as a gain', () => {
    let survived = createBenchSample({ mutant: { status: 'Survived' } }).mutants
    let mutants = new Map([
      ...createBenchSample().mutants,
      ['b', [...survived.values()][0]!],
      ['c', [...survived.values()][0]!],
    ])
    let lines = formatScenario(
      [{ ms: 200, mutants }],
      [{ runs: 'none', ms: 100 }],
      ['list core: comparison-operator: 2 removed (0123456789ab)'],
    )

    expect(lines).toContain(
      '| list core | 200 | 100 | -50.0%, -100 ms | 0 of 1 | AB 0.50 | other results |',
    )
    expect(lines).toContain(
      '| list core | 1 Killed, 2 Survived → 1 Killed | dry 1, isolated 1 → none | 7,749 | 7,749 | 73 | 73 |',
    )
    expect(lines).toContain(
      '  "list core: comparison-operator: 2 removed (0123456789ab)"',
    )
  })

  it('names what was not compared, without a row for it', () => {
    let text = formatResults(
      [
        {
          problem: 'The base: mootant ended with 1.\nNo such adapter.',
          differences: [],
          name: 'mocha',
          pairs: [],
        },
      ],
      { base: 'b', head: 'a' },
      'Node v26',
    )

    expect(text).toContain('### Not compared')
    expect(text).toContain('- mocha. The base: mootant ended with 1.\n')
    expect(text).not.toContain('No such adapter.')
    expect(text).toContain('Unknown, since nothing was compared.')
    expect(text).not.toContain('| mocha')
    expect(formatScenario([{}], [{}])).not.toContain('### Not compared')
  })

  it('shows every value of runs that disagree', () => {
    expect(
      formatScenario([{}, {}], [{}, { runs: 'dry 1, isolated 2' }]).join('\n'),
    ).toContain('dry 1, isolated 1 → dry 1, isolated 1 or dry 1, isolated 2')
  })
})
