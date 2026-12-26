import { describe, expect, it } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'

import { indexIsolatedFacts } from '../../../core/run/index-isolated-facts'

/**
 * Builds the facts of a unit that passed after it reached its mutant.
 *
 * @param unit - Index of the unit, of any type, as an adapter in JavaScript may
 *   give it.
 * @returns Facts with that index.
 */
function createFacts(unit: unknown): IsolatedFacts {
  return {
    unit: unit as number,
    incomplete: null,
    hookError: null,
    loadError: null,
    timedOut: false,
    reached: true,
    duration: 1,
    strays: [],
    tests: [],
    hits: 1,
  }
}

describe('indexIsolatedFacts', () => {
  it('finds the facts of each unit whatever their order and leaves out the units without facts', () => {
    let units = [3, 0, 1].map(createFacts)
    let index = indexIsolatedFacts(units, 4)

    expect(indexIsolatedFacts([], 4).size).toBe(0)
    expect(index.size).toBe(3)
    expect([0, 1, 2, 3].map(unit => index.get(unit))).toStrictEqual([
      units[1],
      units[2],
      undefined,
      units[0],
    ])
  })

  it.each([
    [-1, '-1'],
    [0.5, '0.5'],
    [Number.NaN, 'NaN'],
    [1, '1'],
    [2, '2'],
    ['0', "'0'"],
    [undefined, 'undefined'],
  ])('refuses the index %o in a plan of one unit', (unit, shown) => {
    expect(() =>
      indexIsolatedFacts([createFacts(unit), createFacts(0)], 1),
    ).toThrow(
      new Error(
        `The test runner adapter is invalid: "runIsolated" reported unit ${shown}, which is not an index of its plan of 1 unit.`,
      ),
    )
  })

  it('refuses a second entry of a unit, an equal one and the same one too', () => {
    let [first, last] = [0, 1].map(createFacts)
    let error = new Error(
      'The test runner adapter is invalid: "runIsolated" reported unit 1 more than once.',
    )

    expect(() =>
      indexIsolatedFacts([first!, last!, { ...last!, reached: false }], 2),
    ).toThrow(error)
    expect(() =>
      indexIsolatedFacts([last!, first!, createFacts(1)], 2),
    ).toThrow(error)
    expect(() => indexIsolatedFacts([last!, last!], 2)).toThrow(error)
  })
})
