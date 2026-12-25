import { expect, it } from 'bun:test'

import { openStore } from '../src/store.js'

it('opens a store', () => {
  expect(openStore('memory')).toBeTruthy()
})
