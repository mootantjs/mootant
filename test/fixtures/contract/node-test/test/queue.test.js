import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { hasTicket, returnTicket, takeTicket } from '../lib/ticket.js'
import { isFree } from '../src/price.js'

// Only a mutant takes the ticket here, so no other run of the file changes
// anything.
describe('queue', () => {
  it('gives no ticket for zero', () => {
    if (!isFree(0)) {
      takeTicket()
    }
    assert.equal(hasTicket(), false)
  })

  it('takes a ticket back', () => {
    if (hasTicket()) {
      returnTicket()
    }
  })
})
