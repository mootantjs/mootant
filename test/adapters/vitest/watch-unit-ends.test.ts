import {
  writeFileSync,
  mkdtempSync,
  readdirSync,
  mkdirSync,
  rmSync,
} from 'node:fs'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { watchUnitEnds } from '../../../adapters/vitest/watch-unit-ends'

vi.mock(import('node:fs'), async importOriginal => {
  let actual = await importOriginal()
  return { ...actual, rmSync: vi.fn(actual.rmSync) }
})

/**
 * Work directory of the current test, with its `done` folder.
 */
let directory = ''

/**
 * Listeners of the answers of the workers.
 */
let listeners: (() => void)[] = []

/**
 * Ends the calls of the listeners.
 */
let leave = vi.fn<() => void>()

/**
 * Pool whose workers answer when a test calls `listeners`.
 */
let pool = {
  onAnswer: (listener: () => void) => {
    listeners.push(listener)
    return leave
  },
}

/**
 * Marks a unit as finished, as its worker does.
 *
 * @param name - Name of its file.
 */
function finish(name: string): void {
  writeFileSync(path.join(directory, 'done', name), '')
}

describe('watchUnitEnds', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    listeners = []
    leave.mockClear()
    directory = mkdtempSync(path.join(tmpdir(), 'mootant-done-'))
    mkdirSync(path.join(directory, 'done'))
  })

  afterEach(() => {
    vi.useRealTimers()
    rmSync(directory, { recursive: true })
  })

  it('calls back once per finished unit with its name, on every look and at the stop', () => {
    let ends = vi.fn<(name: string) => void>()
    let watch = watchUnitEnds(directory, pool, ends)
    finish('a-0')
    finish('a-1')
    vi.advanceTimersByTime(200)

    expect(ends).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(200)

    expect(ends).toHaveBeenCalledTimes(2)

    finish('b-0')
    let names = watch.stop()
    vi.advanceTimersByTime(1000)

    expect(ends.mock.calls).toStrictEqual([['a-0'], ['a-1'], ['b-0']])
    expect(names).toStrictEqual(new Set(['a-0', 'a-1', 'b-0']))
    expect(leave).toHaveBeenCalledExactlyOnceWith()
  })

  it('calls back at once when a worker answers, and removes the files it saw, so no look reads them again', () => {
    let ends = vi.fn<(name: string) => void>()
    watchUnitEnds(directory, pool, ends)
    finish('a-0')
    listeners[0]!()

    expect(ends.mock.calls).toStrictEqual([['a-0']])
    expect(readdirSync(path.join(directory, 'done'))).toStrictEqual([])
  })

  it('calls back once for a file that the system does not remove', () => {
    let ends = vi.fn<(name: string) => void>()
    vi.mocked(rmSync).mockImplementationOnce(() => {
      throw new Error('EPERM')
    })
    let watch = watchUnitEnds(directory, pool, ends)
    finish('a-0')
    listeners[0]!()
    watch.stop()

    expect(ends.mock.calls).toStrictEqual([['a-0']])
  })

  it('watches nothing without a callback', () => {
    let watch = watchUnitEnds('/missing', pool, undefined)

    expect(watch.stop()).toStrictEqual(new Set())
    expect(listeners).toStrictEqual([])
  })
})
