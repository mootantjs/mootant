import { describe, expect, it, vi } from 'vitest'
import { parseEnv } from 'node:util'

import { listPlainMembers } from '../../../core/cache/list-plain-members'

/**
 * A class whose instances look like plain objects.
 */
class Options {
  /**
   * Test files.
   */
  public files = ['a']
}

/**
 * A class whose instances are arrays.
 */
class Files extends Array<string> {}

describe('listPlainMembers', () => {
  it('lists the values of a plain object and of a plain array in order', () => {
    let files = ['b', 'a']

    expect(listPlainMembers({ command: undefined, retries: 0, files })).toEqual(
      [undefined, 0, files],
    )
    expect(listPlainMembers(files)).toStrictEqual(['b', 'a'])
    expect(listPlainMembers({})).toStrictEqual([])
    expect(listPlainMembers([])).toStrictEqual([])
  })

  it('lists the values of an object without a prototype, such as the variables parseEnv gives', () => {
    expect(listPlainMembers(parseEnv('MODE=test'))).toStrictEqual(['test'])
    expect(listPlainMembers(Object.create(null))).toStrictEqual([])
  })

  it('reads no member through a getter', () => {
    let read = vi.fn(() => 'a')
    let item = { enumerable: true, get: read }

    expect(listPlainMembers(Object.defineProperty([], 0, item))).toBeNull()
    expect(
      listPlainMembers(Object.defineProperty({}, 'files', item)),
    ).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'a'],
    ['a function', () => 1],
    ['a map', new Map([['a', 1]])],
    ['a date', new Date(0)],
    ['an object of a class', new Options()],
    ['a proxy, which may hide its members', new Proxy({}, {})],
    ['an array of a class', Files.from(['a'])],
    ['an array without a prototype', Object.setPrototypeOf(['a'], null)],
    // eslint-disable-next-line no-sparse-arrays
    ['an array with a hole', [1, , 2]],
    ['an array with a hole at its end', Object.assign([1], { length: 2 })],
    ['an array with a named member', Object.assign([1], { a: 1 })],
    [
      'an array with a member named by a symbol',
      Object.assign([1], { [Symbol('a')]: 1 }),
    ],
    [
      'an array with a hole and a named member',
      // eslint-disable-next-line no-sparse-arrays
      Object.assign([1, , 2], { a: 1 }),
    ],
    [
      'an array with an item that is not enumerable',
      Object.defineProperty([], 0, { value: 'a' }),
    ],
    ['an object with a member named by a symbol', { [Symbol('a')]: 1 }],
    [
      'an object with a member that is not enumerable',
      Object.defineProperty({}, 'files', { value: ['a'] }),
    ],
  ])('gives null for %s', (_name, value) => {
    expect(listPlainMembers(value)).toBeNull()
  })
})
