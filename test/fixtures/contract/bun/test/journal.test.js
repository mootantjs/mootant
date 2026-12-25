import { expect, it } from 'bun:test'

import { readJournal } from '../lib/journal.js'
import { isFree } from '../src/price.js'

it('has nothing in the journal, which it reads unless zero is free', () => {
  expect(isFree(0) ? '' : readJournal()).toBe('')
})
