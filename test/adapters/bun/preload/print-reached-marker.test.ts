import { beforeEach, describe, expect, it, vi } from 'vitest'

import { printReachedMarker } from '../../../../adapters/bun/preload/print-reached-marker'

/**
 * The `writeSync` that `node:fs` has: the first one as the module loads, and
 * another one once a test replaces it.
 */
let { writeSync, fs } = vi.hoisted(() => {
  let write = vi.fn<() => number>()
  return { fs: { writeSync: write }, writeSync: write }
})

vi.mock(import('node:fs'), async importOriginal => {
  let actual = await importOriginal()
  return {
    ...actual,
    get writeSync() {
      return fs.writeSync
    },
  }
})

/**
 * Makes the error of a failed write.
 *
 * @param code - What the system says, such as `EAGAIN` of a full pipe.
 * @returns The error that `writeSync` throws then.
 */
function createWriteError(code: string): Error {
  return Object.assign(new Error('write failed'), { code })
}

describe('printReachedMarker', () => {
  beforeEach(() => {
    writeSync.mockReset()
  })

  it('writes the marker on a line of its own to standard error', () => {
    printReachedMarker()

    expect(writeSync).toHaveBeenCalledExactlyOnceWith(
      2,
      '\n--mootant-reached--\n',
    )
  })

  it('writes it again until the pipe takes it', () => {
    writeSync
      .mockImplementationOnce(() => {
        throw createWriteError('EAGAIN')
      })
      .mockImplementationOnce(() => {
        throw createWriteError('EAGAIN')
      })
    let start = performance.now()
    printReachedMarker()

    expect(writeSync).toHaveBeenCalledTimes(3)
    expect(performance.now() - start).toBeGreaterThanOrEqual(9)
  })

  it('goes on when a test replaces what it uses', () => {
    writeSync.mockImplementationOnce(() => {
      throw createWriteError('EAGAIN')
    })
    let wait = vi.spyOn(Atomics, 'wait')
    let replaced = vi.fn<() => number>()
    fs.writeSync = replaced
    printReachedMarker()
    fs.writeSync = writeSync

    expect(writeSync).toHaveBeenCalledTimes(2)
    expect(replaced).not.toHaveBeenCalled()
    expect(wait).not.toHaveBeenCalled()
  })

  it('goes on without a standard error', () => {
    writeSync.mockImplementation(() => {
      throw createWriteError('EPIPE')
    })
    printReachedMarker()

    expect(writeSync).toHaveBeenCalledExactlyOnceWith(
      2,
      '\n--mootant-reached--\n',
    )
  })
})
