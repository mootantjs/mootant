import { expect, test } from 'vitest'

import { greet } from '../src/greet.ts'

// Leaves mutants that only the type check of survivors tells apart.
test('greets a user', () => {
  expect(greet({ name: 'Ann' })).toBe('Ann')
})
