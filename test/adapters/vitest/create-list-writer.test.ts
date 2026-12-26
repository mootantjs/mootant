import { describe, expect, it } from 'vitest'

import { createListWriter } from '../../../adapters/vitest/create-list-writer'
import { createListReader } from '../../../adapters/vitest/create-list-reader'

describe('createListWriter', () => {
  it('writes each path once and a list it wrote before as its number', () => {
    let { takePaths, write } = createListWriter()
    let list = ['a.ts', 'b.ts']

    expect(write(list)).toStrictEqual([0, 1])
    expect(write(['b.ts', 'c.ts'])).toStrictEqual([1, 2])
    expect(takePaths()).toStrictEqual(['a.ts', 'b.ts', 'c.ts'])
    expect(write(list)).toBe(0)
    expect(write([])).toStrictEqual([])
    expect(write(['c.ts', 'd.ts'])).toStrictEqual([2, 3])
    expect(takePaths()).toStrictEqual(['d.ts'])
    expect(takePaths()).toStrictEqual([])
  })

  it('writes what a reader reads back, with one list for one list', () => {
    let { takePaths, write } = createListWriter()
    let readPaths = createListReader()
    let [first, second] = [
      ['a.ts', 'b.ts'],
      ['b.ts', 'c.ts'],
    ] as [string[], string[]]
    let messages = [
      [first, second, first],
      [second, ['d.ts', 'a.ts']],
    ].map(lists => ({ lists: lists.map(write), paths: takePaths() }))
    let read = messages.map(({ paths, lists }) => lists.map(readPaths(paths)))

    expect(read).toStrictEqual([
      [first, second, first],
      [second, ['d.ts', 'a.ts']],
    ])
    expect(read[0]![2]).toBe(read[0]![0])
    expect(read[1]![0]).toBe(read[0]![1])
  })
})
