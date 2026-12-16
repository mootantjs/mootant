import type { MockInstance } from 'vitest'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'

import { stopProcessGroup } from '../../../adapters/shared/stop-process-group'

vi.mock(import('node:child_process'), () => ({ spawnSync: vi.fn() }))

/**
 * Makes the test run as on an operating system.
 *
 * @param platform - Value of `process.platform`.
 * @returns Mock of `process.kill`, which reaches no process.
 */
function mockPlatform(
  platform: NodeJS.Platform,
): MockInstance<typeof process.kill> {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  return vi.spyOn(process, 'kill').mockReturnValue(true)
}

/**
 * Creates an error with a code, as `process.kill` throws.
 *
 * @param code - Code such as `ESRCH`.
 * @returns Error with that code.
 */
function createError(code: string): Error {
  return Object.assign(new Error(code), { code })
}

describe('stopProcessGroup', () => {
  afterEach(() => {
    vi.resetAllMocks()
    vi.restoreAllMocks()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('kills the process group', () => {
    let kill = mockPlatform('linux')
    stopProcessGroup(42)

    expect(kill.mock.calls).toStrictEqual([[-42, 'SIGKILL']])
    expect(spawnSync).not.toHaveBeenCalled()
  })

  it('leaves a group that is gone', () => {
    let kill = mockPlatform('linux').mockImplementation(() => {
      throw createError('ESRCH')
    })
    stopProcessGroup(42)

    expect(kill).toHaveBeenCalledExactlyOnceWith(-42, 'SIGKILL')
  })

  it('kills the process alone where groups cannot be signalled', () => {
    let kill = mockPlatform('linux')
      .mockImplementationOnce(() => {
        throw createError('EINVAL')
      })
      .mockReturnValueOnce(true)
    stopProcessGroup(42)

    expect(kill.mock.calls).toStrictEqual([
      [-42, 'SIGKILL'],
      [42, 'SIGKILL'],
    ])

    kill.mockImplementation(() => {
      throw createError('EPERM')
    })

    expect(() => {
      stopProcessGroup(42)
    }).not.toThrow()
  })

  it('kills the tree of the process with taskkill on Windows, whatever it answers', () => {
    let kill = mockPlatform('win32')
    vi.stubEnv('SystemRoot', 'D:\\Windows')
    vi.mocked(spawnSync)
      .mockReturnValueOnce({ status: 0 } as never)
      .mockReturnValueOnce({ status: 128 } as never)
    stopProcessGroup(42)
    stopProcessGroup(42)
    let call = [
      'D:\\Windows\\System32\\taskkill.exe',
      ['/T', '/F', '/PID', '42'],
      { windowsHide: true, stdio: 'ignore' },
    ]

    expect(vi.mocked(spawnSync).mock.calls).toStrictEqual([call, call])
    expect(kill).not.toHaveBeenCalled()
  })

  it('looks for taskkill in the default Windows folder without SystemRoot', () => {
    mockPlatform('win32')
    vi.stubEnv('SystemRoot', undefined)
    vi.mocked(spawnSync).mockReturnValue({ status: 0 } as never)
    stopProcessGroup(42)

    expect(vi.mocked(spawnSync).mock.calls[0]![0]).toBe(
      'C:\\Windows\\System32\\taskkill.exe',
    )
  })

  it('kills the process alone on Windows when taskkill cannot start', () => {
    let kill = mockPlatform('win32')
    vi.mocked(spawnSync).mockReturnValue({
      error: createError('ENOENT'),
      status: null,
    } as never)
    stopProcessGroup(42)

    expect(kill.mock.calls).toStrictEqual([[42, 'SIGKILL']])

    kill.mockImplementation(() => {
      throw createError('ESRCH')
    })

    expect(() => {
      stopProcessGroup(42)
    }).not.toThrow()
  })
})
