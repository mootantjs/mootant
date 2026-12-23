import { describe, expect, it } from 'vitest'

import { isPlainData } from '../../../core/cache/is-plain-data'

/**
 * Builds an object that holds itself.
 *
 * @returns The object.
 */
function createCycle(): unknown {
  let cycle: { self?: unknown } = {}
  cycle.self = [cycle]
  return cycle
}

describe('isPlainData', () => {
  it('takes strings, booleans, finite numbers, arrays and plain objects', () => {
    expect(
      isPlainData({
        env: { MODE: 'test', CI: '' },
        files: ['b', ['a']],
        fresh: false,
        retries: 0,
        suites: [],
        extra: {},
      }),
    ).toBe(true)
  })

  it('takes an object that is in the value twice', () => {
    let shared = { a: 1 }

    expect(isPlainData([shared, shared])).toBe(true)
  })

  it.each<[string, unknown]>([
    ['undefined, which may stand for a setting nobody could tell', undefined],
    ['null, which may stand for one too', null],
    ['NaN', Number.NaN],
    ['an infinity', Infinity],
    ['-0, whose JSON text is that of 0', -0],
    ['a bigint', 1n],
    ['a symbol', Symbol('a')],
    ['a function', () => 1],
    ['an object of a class', new Date(0)],
    ['an object that holds itself', createCycle()],
    [
      'an array with an item from a getter',
      Object.defineProperty([], 0, { enumerable: true, get: () => 'a' }),
    ],
  ])('refuses %s, and what holds it', (_name, value) => {
    expect(isPlainData(value)).toBe(false)
    expect(isPlainData({ a: ['a', value] })).toBe(false)
    expect(isPlainData({ a: { c: value, b: 'b' } })).toBe(false)
  })
})
