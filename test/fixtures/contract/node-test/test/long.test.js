import { describe, it } from 'node:test'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('long', () => {
  it('waits 5 s', { timeout: 10_000 }, async () => {
    await wait(pickDelay(true, 5000, 0))
  })
})
