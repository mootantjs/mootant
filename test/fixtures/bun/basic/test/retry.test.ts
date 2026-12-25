import { expect, test } from 'bun:test'

import { retry } from '../src/retry.ts'

function failBefore(limit: number): (attempt: number) => number {
  return attempt => {
    if (attempt < limit) {
      throw new Error(`Attempt ${attempt} failed`)
    }
    return attempt
  }
}

test('gives the result of the attempt that works', async () => {
  await expect(retry(failBefore(2), 3)).resolves.toBe(2)
})

test('gives up', async () => {
  await expect(retry(failBefore(4), 3)).rejects.toThrow('Attempt 3 failed')
})
