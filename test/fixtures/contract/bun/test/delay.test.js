import { beforeAll, describe, expect, it } from 'bun:test'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('delay', () => {
  let ready = false

  beforeAll(async () => {
    await wait(pickDelay(true, 10, 450))
    ready = true
  }, 200)

  it('is ready', () => {
    expect(ready).toBe(true)
  })
})
