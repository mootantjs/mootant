import { test as base, expect } from 'bun:test'

import { isPositive, add } from '../src/math.js'

const test = base.extend({ five: 5 })

test('adds', ({ five }) => {
  expect(add(2, 3)).toBe(five)
})

test('tells a positive number', () => {
  expect(isPositive(1)).toBe(true)
  expect(isPositive(-1)).toBe(false)
})
