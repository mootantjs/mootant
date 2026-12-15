import assert from 'node:assert/strict'

import { afterAll, describe, it } from 'vitest'

import { hold, release } from '../lib/hold.js'
import { isFree } from '../src/price.js'

await hold()

afterAll(release)

describe('isFree', () => {
  it('is true for zero', () => {
    assert.equal(isFree(0), true)
  })

  it('is false for a price', () => {
    assert.equal(isFree(5), false)
  })
})
