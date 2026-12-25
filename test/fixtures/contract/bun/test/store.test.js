import { beforeAll, describe, expect, it } from 'bun:test'

import { openStore } from '../src/store.js'

describe('store', () => {
  let store

  beforeAll(() => {
    store = openStore('memory')
  })

  it('keeps a value', () => {
    store.set('a', 1)
    expect(store.get('a')).toBe(1)
  })

  it('refuses another kind', () => {
    expect(() => openStore('disk')).toThrow(/No store of kind disk/u)
  })
})
