import { describe, expect, it } from 'vitest'

import { getMedian } from '../../../scripts/bench/get-median'

describe('getMedian', () => {
  it('gives the value in the middle by size', () => {
    expect(getMedian([100, 9, 20])).toBe(20)
  })
})
