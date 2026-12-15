import assert from 'node:assert/strict'

import { beforeAll, describe, it } from 'vitest'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('delay', () => {
  let ready = false

  beforeAll(async () => {
    await wait(pickDelay(true, 10, 450))
    ready = true
  }, 200)

  it('is ready', () => {
    assert.equal(ready, true)
  })
})
