import assert from 'node:assert/strict'

import { it } from 'vitest'

import { openStore } from '../src/store.js'

it('opens a store', () => {
  assert.ok(openStore('memory'))
})
