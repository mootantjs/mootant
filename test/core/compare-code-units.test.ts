import { describe, expect, it } from 'vitest'

import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * The letter é, U+00E9, whose code unit comes after every ASCII letter.
 */
const E_WITH_ACUTE = '\u{E9}'

/**
 * The full-width tilde, U+FF5E, one code unit above every surrogate.
 */
const FULL_WIDTH_TILDE = '\u{FF5E}'

/**
 * The grinning face, U+1F600, two surrogate code units.
 */
const GRINNING_FACE = '\u{1F600}'

describe('compareCodeUnits', () => {
  it.each([
    ['a', 'b', -1],
    ['b', 'a', 1],
    ['a', 'a', 0],
    ['a', 'ab', -1],
    ['', 'a', -1],
  ])('compares %j with %j', (left, right, expected) => {
    expect(compareCodeUnits(left, right)).toBe(expected)
  })

  it('sorts upper-case letters before lower-case ones', () => {
    expect(['b', 'a', 'Z'].toSorted(compareCodeUnits)).toStrictEqual([
      'Z',
      'a',
      'b',
    ])
  })

  it('sorts accented letters after every ASCII letter', () => {
    expect([E_WITH_ACUTE, 'z', 'e'].toSorted(compareCodeUnits)).toStrictEqual([
      'e',
      'z',
      E_WITH_ACUTE,
    ])
  })

  it('compares UTF-16 code units, not code points', () => {
    expect(compareCodeUnits(FULL_WIDTH_TILDE, GRINNING_FACE)).toBe(1)
  })
})
