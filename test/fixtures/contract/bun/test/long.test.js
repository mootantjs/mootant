import { describe, it } from 'bun:test'

import { pickDelay } from '../src/delay.js'
import { wait } from '../lib/wait.js'

describe('long', () => {
  it('waits 5 s', async () => {
    await wait(pickDelay(true, 5000, 0))
  }, 10_000)
})
