import { beforeAll, describe, expect, it } from 'bun:test'

import { returnTicket, takeTicket } from '../lib/ticket.js'
import { isFree } from '../src/price.js'

describe('ticket', () => {
  beforeAll(() => {
    takeTicket()
  })

  it('is free for zero', () => {
    expect(isFree(0)).toBe(true)
  })

  it('goes back at the end', () => {
    returnTicket()
  })
})
