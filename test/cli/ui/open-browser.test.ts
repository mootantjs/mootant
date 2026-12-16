import type { Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'

import { openBrowser } from '../../../cli/ui/open-browser'

vi.mock(import('node:child_process'), () => ({ spawn: vi.fn() as never }))

/**
 * Address of the page to open.
 */
const PAGE = 'http://127.0.0.1:4321/'

/**
 * Real descriptor of the platform, restored after every test.
 */
let realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

/**
 * Process of the command that opens the browser.
 */
interface FakeChild extends EventEmitter {
  /**
   * Records that the process no longer holds this one.
   */
  unref: Mock<() => void>
}

describe('openBrowser', () => {
  let child: FakeChild

  beforeEach(() => {
    // eslint-disable-next-line unicorn/prefer-event-target -- A ChildProcess is an EventEmitter.
    child = Object.assign(new EventEmitter(), { unref: vi.fn<() => void>() })
    vi.mocked(spawn).mockReturnValue(child as never)
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', realPlatform)
    vi.mocked(spawn).mockReset()
  })

  it.each([
    {
      arguments_: [PAGE],
      platform: 'darwin',
      command: 'open',
      verbatim: false,
    },
    {
      command: 'xdg-open',
      arguments_: [PAGE],
      platform: 'linux',
      verbatim: false,
    },
    {
      platform: 'freebsd',
      command: 'xdg-open',
      arguments_: [PAGE],
      verbatim: false,
    },
    {
      arguments_: ['/c', 'start', '""', PAGE],
      platform: 'win32',
      command: 'cmd',
      verbatim: true,
    },
  ])(
    'opens the page with $command on $platform without waiting for it',
    ({ arguments_, platform, verbatim, command }) => {
      Object.defineProperty(process, 'platform', { value: platform })
      openBrowser(PAGE)

      expect(spawn).toHaveBeenCalledExactlyOnceWith(command, arguments_, {
        windowsVerbatimArguments: verbatim,
        windowsHide: true,
        stdio: 'ignore',
        detached: true,
      })
      expect(child.unref).toHaveBeenCalledExactlyOnceWith()
    },
  )

  it('ignores an error of the command, such as a system without a browser', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    openBrowser(PAGE)

    expect(() =>
      child.emit('error', new Error('spawn xdg-open ENOENT')),
    ).not.toThrow()
  })

  it('leaves the page to be opened by hand when the command cannot start', () => {
    vi.mocked(spawn).mockImplementation(() => {
      throw new Error('spawn EAGAIN')
    })

    expect(() => {
      openBrowser(PAGE)
    }).not.toThrow()
    expect(child.unref).not.toHaveBeenCalled()
  })
})
