import assert from 'node:assert/strict'

import { checked } from '../src/schema.js'

it('has the fields', () => {
  assert.equal(checked, true)
})
