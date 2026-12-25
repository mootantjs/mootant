import { describe, expect, it } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { TryFacts } from '../../../types/adapter/try-facts'

import { listTellingTries } from '../../../adapters/shared/list-telling-tries'
import { createTryFacts } from '../../helpers/create-try-facts'

/**
 * Lists the telling tries of a unit by the names of their tests.
 *
 * @param tries - Test and what differs from a pass, for each try.
 * @param facts - What else the unit tells.
 * @returns Names of the tests whose tries stay.
 */
function list(
  tries: readonly [test: string, facts?: Partial<TryFacts>][],
  facts: Partial<IsolatedFacts> = {},
): string[] {
  return listTellingTries({
    tests: tries.map(([test, fields]) => createTryFacts({ ...fields, test })),
    incomplete: null,
    hookError: null,
    loadError: null,
    timedOut: false,
    reached: true,
    duration: 1,
    strays: [],
    unit: 0,
    hits: 1,
    ...facts,
  }).map(({ test }) => test)
}

describe('listTellingTries', () => {
  it('keeps only the first try that reached the mutant when nothing failed', () => {
    expect(
      list([['a'], ['b', { reached: true }], ['c', { reached: true }], ['d']]),
    ).toStrictEqual(['b'])
    expect(list([['a'], ['b', { skipped: true }]])).toStrictEqual([])
    expect(list([])).toStrictEqual([])
  })

  it.each([
    ['failed', { failed: true }],
    ['ran out of time', { timedOut: true }],
  ])(
    'keeps the tries that %s up to the one that decides, with the first that reached the mutant',
    (_what, facts) => {
      expect(
        list([
          ['a', facts],
          ['b'],
          ['c', { reached: true }],
          ['d'],
          ['e', facts],
          ['f'],
          ['g', facts],
          ['h', { strays: ['x'] }],
        ]),
      ).toStrictEqual(['a', 'c', 'e'])
    },
  )

  it('keeps the failed try with the most hits, the first of them on a tie', () => {
    let failed = { reached: true, failed: true }

    expect(
      list([
        ['a', { ...failed, hits: 1 }],
        ['b', { ...failed, hits: 2 }],
        ['c', { reached: true, hits: 9 }],
        ['d', { ...failed, hits: 5 }],
        ['e', { ...failed, hits: 5 }],
      ]),
    ).toStrictEqual(['a', 'd'])
  })

  it('keeps a failed try that is the first to reach the mutant once', () => {
    expect(
      list([['a'], ['b', { reached: true, failed: true }], ['c']]),
    ).toStrictEqual(['b'])
  })

  it('keeps the tries with stray errors, which may be a kill or not', () => {
    expect(
      list([
        ['a', { strays: ['x'] }],
        ['b'],
        ['c', { reached: true }],
        ['d', { strays: ['y'], reached: true }],
      ]),
    ).toStrictEqual(['a', 'c', 'd'])
  })

  it.each<[string, [string, Partial<TryFacts>?][], Partial<IsolatedFacts>?]>([
    [
      'a try failed before the reach',
      [['a', { failed: true }], ['b', { reached: true }], ['c']],
    ],
    ['a try failed without a reach', [['a'], ['b', { failed: true }], ['c']]],
    [
      'a suite hook failed',
      [['a'], ['b', { reached: true }], ['c']],
      { hookError: 'x' },
    ],
    ['an error came outside tests', [['a'], ['b'], ['c']], { strays: ['x'] }],
  ])('keeps every try when %s', (_what, tries, facts) => {
    expect(list(tries, facts)).toStrictEqual(['a', 'b', 'c'])
  })
})
