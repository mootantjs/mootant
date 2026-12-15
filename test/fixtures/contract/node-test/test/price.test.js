import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import { hold, release } from '../lib/hold.js'
import { isFree } from '../src/price.js'

await hold()

after(release)

describe('isFree', () => {
  it('is true for zero', () => {
    assert.equal(isFree(0), true)
  })

  it('is false for a price', () => {
    assert.equal(isFree(5), false)
  })
})
