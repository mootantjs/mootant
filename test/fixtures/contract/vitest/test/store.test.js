import assert from 'node:assert/strict'

import { beforeAll, describe, it } from 'vitest'

import { openStore } from '../src/store.js'

describe('store', () => {
  let store

  beforeAll(() => {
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
