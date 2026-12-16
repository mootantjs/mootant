import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'

import { isGroupAlive } from '../../../adapters/shared/is-group-alive'

describe('isGroupAlive', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.skipIf(process.platform === 'win32')(
    'tells whether a process of a group is left',
    async () => {
      let child = spawn(
        process.execPath,
        ['-e', 'setTimeout(() => {}, 5000)'],
        {
          stdio: 'ignore',
          detached: true,
        },
      )

      expect(isGroupAlive(child.pid!)).toBe(true)

      child.kill('SIGKILL')
      await new Promise(resolve => {
        child.once('exit', resolve)
      })

      expect(isGroupAlive(child.pid!)).toBe(false)
    },
  )

  it('counts a group that cannot be looked at as alive', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('denied'), { code: 'EPERM' })
    })

    expect(isGroupAlive(1)).toBe(true)
  })

  it('counts every group as alive on Windows without signalling it', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    let kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('gone'), { code: 'ESRCH' })
    })

    expect(isGroupAlive(42)).toBe(true)
    expect(kill).not.toHaveBeenCalled()
  })
})
