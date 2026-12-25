import { expect, it } from 'bun:test'

import { pickDelay } from '../src/delay.js'
import { isFree } from '../src/price.js'
import { wait } from '../lib/wait.js'

// The sources give a part of two names, so a mutant can give a test a name that
// the dry run did not have.
it(`is ${isFree(0)} for zero`, () => {
  expect(isFree(0)).toBe(true)
})

it('is false for one', () => {
  expect(isFree(1)).toBe(false)
})

it(`waits ${pickDelay(true, 10, 450)} ms`, async () => {
  await wait(pickDelay(true, 10, 450))
}, 200)
