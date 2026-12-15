import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('delay', () => {
  let ready = false

  before(
    async () => {
      await wait(pickDelay(true, 10, 450))
      ready = true
    },
    { timeout: 200 },
  )

  it('is ready', () => {
    assert.equal(ready, true)
  })
})
