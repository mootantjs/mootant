import { afterEach, beforeEach } from 'bun:test'

import { openings } from '../src/session.ts'

beforeEach(() => {
  openings.length = 0
})

afterEach(() => {
  if (openings.length > 2) {
    throw new Error('A test opened too many sessions')
  }
})
