import { expect, it } from 'bun:test'

import { killOnce } from '../lib/kill-once.js'
import { check } from '../src/guard.js'

it('passes a good value', () => {
  expect(check(true)).toBe(true)
  killOnce()
})
