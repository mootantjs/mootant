import { describe, expect, it, test } from 'bun:test'

import { add, clamp } from '../src/math.ts'

describe('add', () => {
  test.each([
    [1, 2, 3],
    [0, 0, 0],
  ])('%d and %d make %d', (left, right, sum) => {
    expect(add(left, right)).toBe(sum)
  })
})

describe('clamp', () => {
  it('keeps a value below the limit', () => {
    expect(clamp(3, 5)).toBe(3)
  })

  it('cuts a value above the limit', () => {
    expect(clamp(9, 5)).toBe(5)
  })

  it.skip('raises a value below zero', () => {
    expect(clamp(-1, 5)).toBe(0)
  })
})
