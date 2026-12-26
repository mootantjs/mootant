import { spawn, fork } from 'node:child_process'
import { describe, expect, it } from 'vitest'

import { waitForHostEnd } from '../../../adapters/vitest/wait-for-host-end'

/**
 * Starts a Node.js process that runs a script.
 *
 * @param script - Source of the script.
 * @returns The process.
 */
function start(script: string): ReturnType<typeof spawn> {
  return spawn(process.execPath, ['-e', script], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

describe('waitForHostEnd', () => {
  it.each([
    { script: 'process.exit(3)', how: 'exited with code 3' },
    {
      script: "process.kill(process.pid, 'SIGKILL')",
      how: 'was stopped by SIGKILL',
    },
  ])('tells that a process $how', async ({ script, how }) => {
    await expect(waitForHostEnd(start(script))).resolves.toBe(how)
  })

  it('waits for the output', async () => {
    let child = start("process.stdout.write('x'.repeat(500_000))")
    let length = 0
    child.stdout!.on('data', (chunk: Buffer) => {
      length += chunk.length
    })
    await waitForHostEnd(child)

    expect(length).toBe(500_000)
  })

  it('does not wait for a process that holds the output', async () => {
    let child = start(
      "let { pid } = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'inherit' })\nconsole.log(pid)\nprocess.exit()",
    )
    let holder = 0
    child.stdout!.once('data', chunk => {
      holder = Number(chunk)
    })

    await expect(waitForHostEnd(child)).resolves.toBe('exited with code 0')
    expect(child.stdout!.destroyed).toBe(true)

    process.kill(holder, 'SIGKILL')
  })

  it('tells that a process could not start', async () => {
    let child = fork('host.js', { execPath: '/missing/node', silent: true })

    await expect(waitForHostEnd(child)).resolves.toBe(
      'could not start (spawn /missing/node ENOENT)',
    )
  })
})
