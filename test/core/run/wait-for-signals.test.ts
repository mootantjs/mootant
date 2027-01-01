import { setImmediate, setTimeout } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { once } from 'node:events'

import { waitForSignals } from '../../../core/run/wait-for-signals'

describe('waitForSignals', () => {
  /**
   * Windows cannot send a signal to a process that listens for it.
   */
  it.skipIf(process.platform === 'win32').each([
    { event: 'a file operation', start: () => stat('.') },
    {
      start: () => once(spawn(process.execPath, ['--version']), 'exit'),
      event: 'the end of a child process',
    },
    { start: () => setTimeout(1), event: 'a timer' },
    { start: () => setImmediate(), event: 'an immediate' },
  ])(
    'lets Node handle a signal that came right after $event',
    async ({ start }) => {
      let { promise, resolve } = Promise.withResolvers<null>()
      let handled = false
      process.once('SIGHUP', () => {
        handled = true
        resolve(null)
      })
      await start()
      process.kill(process.pid, 'SIGHUP')
      await waitForSignals()
      let inTime = handled
      /**
       * A signal that nothing listens for would end the worker.
       */
      await promise

      expect(inTime).toBe(true)
    },
  )
})
