import assert from 'node:assert/strict'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('delay', () => {
  let ready = false

  before(async function () {
    this.timeout(200)
    await wait(pickDelay(true, 10, 450))
    ready = true
  })

  it('is ready', () => {
    assert.equal(ready, true)
  })
})
