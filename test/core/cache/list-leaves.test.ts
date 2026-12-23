import { describe, expect, it } from 'vitest'

import { listLeaves } from '../../../core/cache/list-leaves'

describe('listLeaves', () => {
  it('takes plain objects and arrays apart at every depth and keeps the rest whole', () => {
    let map = new Map([['a', [1]]])

    expect(
      listLeaves({
        env: { MODE: undefined },
        files: ['b', ['a']],
        none: {},
        map,
      }),
    ).toStrictEqual([undefined, 'b', 'a', map])
  })

  it('gives a value that is no plain object or array alone', () => {
    expect(listLeaves('a')).toStrictEqual(['a'])
    expect(listLeaves(null)).toStrictEqual([null])
    expect(listLeaves([])).toStrictEqual([])
  })

  it('gives what an object holds each time the object comes, and one that holds itself whole', () => {
    let shared = { a: 1 }
    let cycle: { self?: unknown } = {}
    cycle.self = [cycle, 'a']

    expect(listLeaves([shared, shared])).toStrictEqual([1, 1])
    expect(listLeaves(cycle)).toStrictEqual([cycle, 'a'])
  })
})
