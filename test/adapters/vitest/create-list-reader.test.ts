import { describe, expect, it } from 'vitest'

import { createListReader } from '../../../adapters/vitest/create-list-reader'

describe('createListReader', () => {
  it('reads lists of the paths of all messages so far and gives a list for its number', () => {
    let readPaths = createListReader()
    let read = readPaths(['a.ts', 'b.ts'])
    let list = read([1, 0])

    expect(list).toStrictEqual(['b.ts', 'a.ts'])

    let next = readPaths(['c.ts'])

    expect(next([2, 0])).toStrictEqual(['c.ts', 'a.ts'])
    expect(next(0)).toBe(list)
  })
})
