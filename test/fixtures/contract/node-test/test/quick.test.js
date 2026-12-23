import assert from 'node:assert/strict'
import { it } from 'node:test'

import { openStore } from '../src/store.js'

it('opens a store', () => {
  assert.ok(openStore('memory'))
})
