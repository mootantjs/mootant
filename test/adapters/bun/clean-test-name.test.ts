import { describe, expect, it } from 'vitest'

import { cleanTestName } from '../../../adapters/bun/clean-test-name'

/**
 * Characters that XML does not have, so no report has them.
 */
const LOST = String.fromCodePoint(0, 0x1b, 0x1f, 0xff_fe, 0xff_ff)

/**
 * Characters that a report keeps, although they print nothing of their own.
 */
const KEPT = String.fromCodePoint(9, 10, 13, 0x7f, 0x85, 0xff_fd)

describe('cleanTestName', () => {
  it('leaves out the characters that XML does not have', () => {
    expect(cleanTestName(`a${LOST}b${KEPT}c`)).toBe(`ab${KEPT}c`)
  })

  it('writes half of a character as the report does', () => {
    let half = String.fromCodePoint(0xd8_00)

    expect(cleanTestName(`a${half}b`)).toBe(
      `a${String.fromCodePoint(0xff_fd)}b`,
    )
  })

  it.each([
    [' > a', 'a'],
    [' >  >  > a', 'a'],
    ['a >  > b', 'a > b'],
    ['a >  >  >  > b > c', 'a > b > c'],
    ['a > ', 'a > '],
    ['a > b', 'a > b'],
  ])('leaves out the suites without a title: %j', (name, cleaned) => {
    expect(cleanTestName(name)).toBe(cleaned)
  })
})
