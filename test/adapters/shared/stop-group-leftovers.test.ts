import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'

import { stopGroupLeftovers } from '../../../adapters/shared/stop-group-leftovers'

vi.mock(import('node:child_process'), () => ({ spawnSync: vi.fn() }))

describe('stopGroupLeftovers', () => {
  afterEach(() => {
    vi.resetAllMocks()
    vi.restoreAllMocks()
  })

  it('kills what is left of the process group', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    let kill = vi.spyOn(process, 'kill').mockReturnValue(true)
    stopGroupLeftovers(42)

    expect(kill.mock.calls).toStrictEqual([[-42, 'SIGKILL']])
  })

  it('stops nothing on Windows, where the process that exited may have left its id to another', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    let kill = vi.spyOn(process, 'kill').mockReturnValue(true)
    stopGroupLeftovers(42)

    expect(kill).not.toHaveBeenCalled()
    expect(spawnSync).not.toHaveBeenCalled()
  })
})
