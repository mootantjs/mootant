import assert from 'node:assert/strict'
import { it } from 'node:test'

import { checked } from '../src/schema.js'

it('has the fields', () => {
  assert.equal(checked, true)
})
