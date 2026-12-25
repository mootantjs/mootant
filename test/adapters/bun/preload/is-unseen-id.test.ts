import { describe, expect, it } from 'vitest'

import { isUnseenId } from '../../../../adapters/bun/preload/is-unseen-id'

describe('isUnseenId', () => {
  it.each([
    './a.ts?fresh=0.5',
    '/p/a.ts?fresh=0.5',
    '/p/a.ts?v=1.',
    '/p/a.ts?at=10:35',
    '/p/x:y/a.ts',
    '/p/x:y',
    './a:b.ts',
  ])('tells that no hook sees %s', id => {
    expect(isUnseenId(id)).toBe(true)
  })

  it.each([
    './a.ts',
    '/p/a.ts',
    'C:/p/a.ts',
    '/p/a.ts?fresh=1',
    '/p/a.ts?version=1.2.x',
    '/p/a.ts?version=1.é',
    '',
  ])('tells that the hooks see %s', id => {
    expect(isUnseenId(id)).toBe(false)
  })
})
