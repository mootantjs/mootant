import { describe, expect, it } from 'vitest'

import { createDigest } from '../../../core/cache/create-digest'

describe('createDigest', () => {
  it('hashes the JSON text of a value', () => {
    expect(createDigest(['a', 1])).toBe(
      '135f17a475a61afdeeaf3759ad2e45ad1c7abb192395abe47e41fc8e395dc1a9',
    )
    expect(createDigest(['a', 1])).not.toBe(createDigest(['a', 2]))
  })
})
