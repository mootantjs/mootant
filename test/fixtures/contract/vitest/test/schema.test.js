import assert from 'node:assert/strict'

import { it } from 'vitest'

import { checked } from '../src/schema.js'

it('has the fields', () => {
  assert.equal(checked, true)
})
