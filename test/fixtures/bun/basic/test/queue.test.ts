import { describe, expect, test } from 'bun:test'

import { isIdle, work } from '../src/queue.ts'

describe.concurrent('work', () => {
  test('overlaps', async () => {
    expect(await work(10)).toBeGreaterThan(1)
  })

  test('overlaps too', async () => {
    expect(await work(12)).toBeGreaterThan(0)
  })
})

test('ends', () => {
  expect(isIdle()).toBe(true)
})
