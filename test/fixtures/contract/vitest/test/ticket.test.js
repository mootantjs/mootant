import assert from 'node:assert/strict'

import { beforeAll, describe, it } from 'vitest'

import { returnTicket, takeTicket } from '../lib/ticket.js'
import { isFree } from '../src/price.js'

describe('ticket', () => {
  beforeAll(() => {
    takeTicket()
  })

  it('is free for zero', () => {
    assert.equal(isFree(0), true)
  })

  it('goes back at the end', () => {
    returnTicket()
  })
})
