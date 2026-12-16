import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isPositive, add } from '../src/math.js'

test('adds', () => {
  assert.equal(add(2, 3), 5)
})

test('tells a positive number', () => {
  assert.equal(isPositive(1), true)
  assert.equal(isPositive(-1), false)
})
