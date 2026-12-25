import { describe, expect, it } from 'vitest'

import { findNextJobs } from '../../../adapters/shared/find-next-jobs'

describe('findNextJobs', () => {
  it('finds the next job with the key of each job', () => {
    expect(
      findNextJobs(['a', 'b', 'a', 'a', 'c', 'b'].map(key => ({ key }))),
    ).toStrictEqual([2, 5, 3, Infinity, Infinity, Infinity])
  })

  it('finds none without jobs', () => {
    expect(findNextJobs([])).toStrictEqual([])
  })
})
