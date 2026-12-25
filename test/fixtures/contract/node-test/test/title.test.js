import assert from 'node:assert/strict'
import { it } from 'node:test'

import { pickDelay } from '../src/delay.js'
import { isFree } from '../src/price.js'
import { wait } from '../lib/wait.js'

// The sources give a part of two names, so a mutant can give a test a name that
// the dry run did not have.
it(`is ${isFree(0)} for zero`, () => {
  assert.equal(isFree(0), true)
})

it('is false for one', () => {
  assert.equal(isFree(1), false)
})

it(`waits ${pickDelay(true, 10, 450)} ms`, { timeout: 200 }, async () => {
  await wait(pickDelay(true, 10, 450))
})
