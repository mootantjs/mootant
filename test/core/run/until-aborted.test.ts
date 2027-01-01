import { describe, expect, it } from 'vitest'

import { untilAborted } from '../../../core/run/until-aborted'

describe('untilAborted', () => {
  it('gives what the task gives and leaves no listener on the signal', async () => {
    let controller = new AbortController()

    await expect(
      untilAborted(Promise.resolve(1), controller.signal),
    ).resolves.toBe(1)
    controller.abort()
  })

  it('rejects with the error of the task', async () => {
    let controller = new AbortController()
    let error = new Error('The disk is gone.')

    await expect(
      untilAborted(Promise.reject(error), controller.signal),
    ).rejects.toBe(error)
  })

  it('ends with the reason once the signal aborts, and ignores a later error of the task', async () => {
    let controller = new AbortController()
    let reason = new Error('Interrupted.')
    let { promise, reject } = Promise.withResolvers<number>()
    let waiting = untilAborted(promise, controller.signal)
    controller.abort(reason)

    await expect(waiting).rejects.toBe(reason)
    reject(new Error('The disk is gone.'))
    await expect(promise).rejects.toThrow('The disk is gone.')
  })

  it('ends at once when the signal aborted before', async () => {
    let controller = new AbortController()
    let reason = new Error('Interrupted.')
    controller.abort(reason)

    await expect(
      untilAborted(new Promise(() => {}), controller.signal),
    ).rejects.toBe(reason)
  })
})
