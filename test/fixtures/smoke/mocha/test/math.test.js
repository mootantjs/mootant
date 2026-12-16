import assert from 'node:assert/strict'

import { isPositive, add } from '../src/math.js'

it('adds', () => {
  assert.equal(add(2, 3), 5)
})

it('tells a positive number', () => {
  assert.equal(isPositive(1), true)
  assert.equal(isPositive(-1), false)
})
