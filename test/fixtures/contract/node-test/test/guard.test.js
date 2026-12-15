import assert from 'node:assert/strict'
import { it } from 'node:test'

import { killOnce } from '../lib/kill-once.js'
import { check } from '../src/guard.js'

it('passes a good value', () => {
  assert.equal(check(true), true)
  killOnce()
})
