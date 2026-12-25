import { expect, test } from 'bun:test'

import { limits, total } from '../src/limits.ts'

test('waits for all attempts', () => {
  expect(total).toBeGreaterThan(limits.delay)
})
