import { expect, test } from 'vitest'

import { isPositive, add } from '../src/math.js'

test('adds', () => {
  expect(add(2, 3)).toBe(5)
})

test('tells a positive number', () => {
  expect(isPositive(1)).toBe(true)
  expect(isPositive(-1)).toBe(false)
})
