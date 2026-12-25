import { afterAll, describe, expect, it } from 'bun:test'

import { hold, release } from '../lib/hold.js'
import { isFree } from '../src/price.js'

await hold()

afterAll(release)

describe('isFree', () => {
  it('is true for zero', () => {
    expect(isFree(0)).toBe(true)
  })

  it('is false for a price', () => {
    expect(isFree(5)).toBe(false)
  })
})
