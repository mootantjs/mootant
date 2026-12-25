import { expect, it } from 'bun:test'

import { checked } from '../src/schema.js'

it('has the fields', () => {
  expect(checked).toBe(true)
})
