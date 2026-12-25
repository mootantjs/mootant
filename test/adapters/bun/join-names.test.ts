import { describe, expect, it } from 'vitest'

import { joinNames } from '../../../adapters/bun/join-names'

describe('joinNames', () => {
  it.each([
    [['a'], 'a'],
    [['a', 'b'], 'a and b'],
    [['a', 'b', 'c', 'd', 'e'], 'a, b, c, d and e'],
    [['a', 'b', 'c', 'd', 'e', 'f'], 'a, b, c, d, e and 1 more'],
  ])('joins %j as a sentence has them, at most five', (names, text) => {
    expect(joinNames(names)).toBe(text)
  })
})
