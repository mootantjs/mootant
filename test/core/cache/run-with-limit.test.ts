import { describe, expect, it, vi } from 'vitest'

import { runWithLimit } from '../../../core/cache/run-with-limit'

/**
 * Lets everything run that waits for no unfinished task.
 */
async function settle(): Promise<void> {
  await new Promise(resolve => {
    setImmediate(resolve)
  })
}

describe('runWithLimit', () => {
  it('starts the next item in order as soon as a task ends, never more than the limit at once', async () => {
    let items = ['slow', 'first', 'second', 'third']
    let ends = new Map(
      items.map(item => [item, Promise.withResolvers<undefined>()]),
    )
    let started: string[] = []
    let all = runWithLimit(items, 2, async item => {
      started.push(item)
      await ends.get(item)!.promise
    })

    expect(started).toStrictEqual(['slow', 'first'])

    ends.get('first')!.resolve(undefined)
    await settle()

    expect(started).toStrictEqual(['slow', 'first', 'second'])

    ends.get('second')!.resolve(undefined)
    await settle()

    expect(started).toStrictEqual(items)

    ends.get('third')!.resolve(undefined)
    await settle()

    await expect(Promise.race([all, Promise.resolve('running')])).resolves.toBe(
      'running',
    )

    ends.get('slow')!.resolve(undefined)

    await expect(all).resolves.toBeUndefined()
  })

  it('starts no more tasks than there are items', async () => {
    let task = vi.fn<(item: string) => Promise<void>>().mockResolvedValue()

    await runWithLimit(['a', 'b'], 3, task)

    expect(task.mock.calls).toStrictEqual([['a'], ['b']])
  })

  it('resolves without items', async () => {
    let task = vi.fn<(item: string) => Promise<void>>()

    await expect(runWithLimit([], 3, task)).resolves.toBeUndefined()
    expect(task).not.toHaveBeenCalled()
  })
})
