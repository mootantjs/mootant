import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChildProcess } from 'node:child_process'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { BunHandle } from '../../../adapters/bun/types/bun-handle'

import { startTestProcess } from '../../../adapters/shared/start-test-process'
import { startBunProcess } from '../../../adapters/bun/start-bun-process'
import { createBunHandle } from '../../helpers/create-bun-handle'

vi.mock(import('../../../adapters/shared/start-test-process'), () => ({
  startTestProcess: vi.fn(),
}))

/**
 * Session of the current test.
 */
let handle: BunHandle

describe('startBunProcess', () => {
  afterEach(async () => {
    vi.mocked(startTestProcess).mockReset()
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it('starts a process of the session that waits for its unit, and keeps what it was started with', async () => {
    handle = await createBunHandle({ switched: [], files: [] })
    handle.env = { MODE: 'a' }
    let child = new ChildProcess()
    vi.mocked(startTestProcess).mockReturnValue(child)
    let report = path.join(handle.context.workDirectory, 'report', '1.xml')
    let words = ['test', '--reporter=junit', `--reporter-outfile=${report}`]

    expect(startBunProcess(handle, '/p/a.test.ts')).toBe(child)
    expect(startTestProcess).toHaveBeenCalledExactlyOnceWith({
      env: { MOOTANT_UNIT_FD: '3', MODE: 'a' },
      args: [...words, '/p/a.test.ts'],
      groups: handle.groups,
      output: 'pipe',
      node: '/b/bun',
      pipe: true,
      cwd: '/p',
    })
    expect(handle.state.invocations.get(child)).toStrictEqual({
      args: words,
      report,
    })
  })
})
