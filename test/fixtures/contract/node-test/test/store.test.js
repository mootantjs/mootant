import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'

import { openStore } from '../src/store.js'

describe('store', () => {
  let store

  before(() => {
    store = openStore('memory')
  })

  it('keeps a value', () => {
    store.set('a', 1)
    assert.equal(store.get('a'), 1)
  })

  it('refuses another kind', () => {
    assert.throws(() => openStore('disk'), /No store of kind disk/u)
  })
})
