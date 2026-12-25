import { describe, expect, it } from 'vitest'

import { readTypeParameters } from '../../../core/parser/read-type-parameters'

describe('readTypeParameters', () => {
  it.each([
    ['T', ['T']],
    ['T extends string | number, U extends Item<T>', ['T', 'U']],
    ['T extends <V>(value: V, other: string) => void, U = 1', ['T', 'U']],
    ['const T extends readonly string[] = []', ['T']],
    ['\n  T,\n  U,\n', ['T', 'U']],
    ['T // Item', ['T']],
  ])('reads the names of %j', (text, expected) => {
    expect(readTypeParameters(text)).toStrictEqual(expected)
  })

  it.each(['T extends', 'T> = 1', ' '])('reads no name of %j', text => {
    expect(readTypeParameters(text)).toStrictEqual([])
  })
})
