import { describe, expect, it } from 'vitest'

import type { Sample } from '../../../scripts/bench/types/sample'
import type { Side } from '../../../scripts/bench/types/side'

import { measureScenario } from '../../../scripts/bench/measure-scenario'
import { createBenchSample } from '../../helpers/create-bench-sample'

/**
 * Scenario that does not depend on the cache.
 */
const SCENARIO = { command: ['list'], project: 'bench', name: 'list' }

/**
 * Creates a stand-in for a build that gives its samples one after another and
 * repeats the last one.
 *
 * @param samples - Runs of each build, the warm-up first.
 * @returns Function that measures a build once.
 */
function createMeasure(
  samples: Record<Side, Sample[]>,
): (side: Side) => Sample {
  return side =>
    samples[side].length > 1 ? samples[side].shift()! : samples[side][0]!
}

describe('measureScenario', () => {
  it('measures seven pairs in turns after a warm-up', () => {
    let order: Side[] = []
    let { pairs } = measureScenario(SCENARIO, side => {
      order.push(side)
      return createBenchSample({ ms: order.length })
    })

    expect(order.slice(0, 6)).toStrictEqual([
      'base',
      'head',
      'base',
      'head',
      'head',
      'base',
    ])
    expect(order).toHaveLength(16)
    expect(pairs.map(pair => pair.order).join(' ')).toBe('AB BA AB BA AB BA AB')
    expect(pairs.map(({ base, head }) => [base.ms, head.ms])).toStrictEqual([
      [3, 4],
      [6, 5],
      [7, 8],
      [10, 9],
      [11, 12],
      [14, 13],
      [15, 16],
    ])
  })

  it('reports a difference of every run once', () => {
    expect(
      measureScenario(
        SCENARIO,
        createMeasure({
          head: [createBenchSample({ mutant: { verdict: 'Survived' } })],
          base: [createBenchSample()],
        }),
      ).differences,
    ).toStrictEqual([
      'comparison-operator a1b2c3 at src/price.js:2:10: Killed, assertion, test/price.test.js → Survived',
    ])
  })

  it('tells a head that changes from run to run from a steady one', () => {
    let changed = createBenchSample({ mutant: { verdict: 'Survived' } })
    let same = createBenchSample()

    expect(
      measureScenario(
        SCENARIO,
        createMeasure({
          head: [same, same, changed, changed, same],
          base: [same],
        }),
      ).differences,
    ).toStrictEqual([
      'changes from run to run: comparison-operator a1b2c3 at src/price.js:2:10: Killed, assertion, test/price.test.js → Survived',
    ])
  })

  it('ignores the results of the warm-up', () => {
    let first = createBenchSample({ runs: 'dry 1' })

    expect(
      measureScenario(
        SCENARIO,
        createMeasure({
          base: [first, createBenchSample()],
          head: [first, createBenchSample()],
        }),
      ).differences,
    ).toStrictEqual([])
  })

  it('compares nothing when the base changes from run to run', () => {
    let same = createBenchSample()

    expect(
      measureScenario(
        SCENARIO,
        createMeasure({
          base: [same, same, createBenchSample({ runs: 'dry 2' })],
          head: [same],
        }),
      ),
    ).toStrictEqual({
      problem:
        'The base changes from run to run: test runs: dry 1, isolated 1 → dry 2.',
      differences: [],
      name: 'list',
      pairs: [],
    })
  })

  it('compares nothing when the base does not reuse a full cache', () => {
    expect(
      measureScenario({ ...SCENARIO, cache: 'full' }, () =>
        createBenchSample(),
      ),
    ).toMatchObject({
      problem: 'The base does not reuse every result: dry 1, isolated 1.',
      pairs: [],
    })
  })

  it('compares nothing when the base reuses only some results', () => {
    expect(
      measureScenario({ ...SCENARIO, cache: 'full' }, () =>
        createBenchSample({ runs: 'node-test: cached 0' }),
      ).problem,
    ).toBe('The base does not reuse every result: node-test: cached 0.')
  })

  it.each([
    { run: 'warm-up', side: 'base', call: 1 },
    { run: 'warm-up', side: 'head', call: 1 },
    { run: 'first pair', side: 'base', call: 2 },
    { run: 'last pair', side: 'head', call: 8 },
  ])('compares nothing when the $side fails in the $run', row => {
    let calls = 0

    expect(
      measureScenario(SCENARIO, side => {
        if (side === row.side) {
          calls++
          if (calls === row.call) {
            throw new Error('mootant ended with 1.\nNo such adapter.')
          }
        }
        return createBenchSample()
      }),
    ).toStrictEqual({
      problem: `The ${row.side}: mootant ended with 1.\nNo such adapter.`,
      differences: [],
      name: 'list',
      pairs: [],
    })
  })

  it('compares nothing when both builds take another test runner', () => {
    expect(
      measureScenario({ ...SCENARIO, runner: 'jest' }, () =>
        createBenchSample({ runs: 'vitest: dry 1, isolated 1' }),
      ),
    ).toMatchObject({
      problem:
        'The base: The tests did not run with jest: vitest: dry 1, isolated 1.',
      pairs: [],
    })
  })

  it('reports a head that does not reuse a full cache', () => {
    expect(
      measureScenario(
        { ...SCENARIO, cache: 'full' },
        createMeasure({
          base: [createBenchSample({ runs: 'node-test: cached 1' })],
          head: [createBenchSample()],
        }),
      ).differences,
    ).toStrictEqual(['test runs: node-test: cached 1 → dry 1, isolated 1'])
  })
})
