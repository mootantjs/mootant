import { describe, expect, it } from 'vitest'

import { createUnitQueue } from '../../../adapters/jest/create-unit-queue'

/**
 * Lets slots take units in turns until none waits.
 *
 * @param queue - Queue the slots share.
 * @param size - Number of slots.
 * @returns The units each slot took, in order.
 */
function takeInTurns(
  queue: ReturnType<typeof createQueue>,
  size: number,
): string[][] {
  let slots = Array.from({ length: size }, () => ({
    taken: [] as string[],
    units: queue.take(),
  }))
  let active = slots
  while (active.length > 0) {
    active = active.filter(({ units, taken }) => {
      let next = units.next()
      if (next.done) {
        return false
      }
      taken.push(next.value)
      return true
    })
  }
  return slots.map(({ taken }) => taken)
}

/**
 * Creates a queue of three test files with four, three and two units.
 *
 * @returns A queue that no slot has taken from.
 */
function createQueue(): ReturnType<typeof createUnitQueue<string>> {
  return createUnitQueue(
    new Map([
      ['/p/a.test.js', ['a1', 'a2', 'a3', 'a4']],
      ['/p/b.test.js', ['b1', 'b2', 'b3']],
      ['/p/c.test.js', ['c1', 'c2']],
    ]),
  )
}

describe('createUnitQueue', () => {
  it('gives one slot the files one after another, each in its order', () => {
    expect(takeInTurns(createQueue(), 1)).toStrictEqual([
      ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'c1', 'c2'],
    ])
  })

  it('starts every file before a slot helps with one that another slot runs', () => {
    expect(takeInTurns(createQueue(), 2)).toStrictEqual([
      ['a1', 'a2', 'a3', 'a4', 'c2'],
      ['b1', 'b2', 'b3', 'c1'],
    ])
  })

  it('has a slot without a file of its own help with the one that has the most units left', () => {
    expect(takeInTurns(createQueue(), 4)).toStrictEqual([
      ['a1', 'a3', 'b3'],
      ['b1', 'b2'],
      ['c1', 'c2'],
      ['a2', 'a4'],
    ])
  })

  it('leaves the files of the caller as they were', () => {
    let units = ['a1', 'a2']
    takeInTurns(createUnitQueue(new Map([['/p/a.test.js', units]])), 1)

    expect(units).toStrictEqual(['a1', 'a2'])
  })

  it('gives nothing more once stopped, to a slot in the middle of a file too', () => {
    let queue = createQueue()
    let units = queue.take()

    expect(units.next().value).toBe('a1')

    queue.stop()

    expect(units.next().done).toBe(true)
    expect(queue.take().next().done).toBe(true)
  })

  it('gives nothing without files', () => {
    expect(takeInTurns(createUnitQueue(new Map()), 2)).toStrictEqual([[], []])
  })
})
