import assert from 'node:assert/strict'
import { it } from 'node:test'

import { readJournal } from '../lib/journal.js'
import { isFree } from '../src/price.js'

it('has nothing in the journal, which it reads unless zero is free', () => {
  assert.equal(isFree(0) ? '' : readJournal(), '')
})
