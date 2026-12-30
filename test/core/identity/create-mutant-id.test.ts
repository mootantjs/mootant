import { describe, expect, it } from 'vitest'

import { createMutantId } from '../../../core/identity/create-mutant-id'

/**
 * Identity of the first test vector.
 */
const BASE = {
  mutator: 'arithmetic-operator',
  replacement: 'a - b',
  path: 'src/math.ts',
  original: 'a + b',
  occurrence: 0,
  scope: 'add',
}

/**
 * Twelve digits and lowercase letters, the shape of every id.
 */
const ID_SHAPE = /^[\da-z]{12}$/u

/**
 * Letters `i` and `l`, which the alphabet of ids leaves out.
 */
const LETTERS_IL = /[il]/u

/**
 * Letters `o` and `u`, which the alphabet of ids leaves out.
 */
const LETTERS_OU = /[ou]/u

describe('createMutantId', () => {
  it.each([
    // spell-checker: disable-next-line
    ['the base identity', {}, 'rxef04cnhtr7'],
    // spell-checker: disable-next-line
    ['occurrence 1', { occurrence: 1 }, 'k9910akyremp'],
    // spell-checker: disable-next-line
    ['an empty scope', { scope: '' }, '1vwgk50wbfh2'],
    // spell-checker: disable-next-line
    ['the scope sum', { scope: 'sum' }, 'r1stq25p6d72'],
    // spell-checker: disable-next-line
    ['a nested scope', { scope: 'Calculator.add' }, 'h23gnf9xzexv'],
    [
      'line feeds in the texts',
      { replacement: 'a -\n b', original: 'a +\n b' },
      // spell-checker: disable-next-line
      'gyw0g2h844m3',
    ],
    // spell-checker: disable-next-line
    ['a plugin mutator', { mutator: 'acme/no-plus' }, 'mcx5328tes79'],
    // spell-checker: disable-next-line
    ['another path', { path: 'src/lib/math.ts' }, 'wht82w3cajb6'],
    [
      'the research mutator name',
      { mutator: 'ArithmeticOperator' },
      // spell-checker: disable-next-line
      'd24a492ytpkz',
    ],
    [
      'texts outside ASCII',
      { replacement: "'é'", original: "'💚'" },
      // spell-checker: disable-next-line
      'twajtmjymazy',
    ],
    [
      'a long replacement',
      { replacement: 'a - b'.repeat(20_000) },
      // spell-checker: disable-next-line
      'yfd9vwaff0nb',
    ],
  ])('reproduces the vector of %s', (_name, changes, id) => {
    expect(createMutantId({ ...BASE, ...changes })).toBe(id)
  })

  it.each([
    // spell-checker: disable-next-line
    [0, 'rkergjmgbaenf33yy1fzsysqdpsk6v3w'],
    // spell-checker: disable-next-line
    [1, 'x9c2tf6ygaj3bp9c28hxbjyksr551p9x'],
    // spell-checker: disable-next-line
    [2, 'e9cy6bthcs5ysgqxv69h11fej3qgq40r'],
    // spell-checker: disable-next-line
    [3, 'f15fzy94gdvkgddg9nx7r1jvj84vbxwr'],
    // spell-checker: disable-next-line
    [4, '00e1zjycwxfjc876nhp2h7vrydq5dam6'],
    // spell-checker: disable-next-line
    [5, '4a0rkwge60z3cmmgn885qgqm9jdvkeec'],
    // spell-checker: disable-next-line
    [6, 'ckqnxfp36w03w5gp3z96ja1e7m0ne977'],
    // spell-checker: disable-next-line
    [7, 'ny6rrep96s7kw4fw0048kkaxvms0ff0c'],
    // spell-checker: disable-next-line
    [8, 'hrjmn69xrvrkg2ag83bep5ez78mxm0ea'],
    // spell-checker: disable-next-line
    [9, 'ted4kbfcrkc6ev7bbj6xxygz798f31nh'],
    // spell-checker: disable-next-line
    [10, 'rmf0sgv6kd6a67gxz4cq0nyy2bmz058c'],
    // spell-checker: disable-next-line
    [11, '7ped62g65p8rr1wfq5t2rnyh45eqr8zc'],
  ])(
    'reproduces character %i of the first 32 occurrences',
    (position, characters) => {
      let ids = Array.from({ length: 32 }, (_, occurrence) =>
        createMutantId({ ...BASE, occurrence }),
      )

      expect(ids.map(id => id[position]).join('')).toBe(characters)
    },
  )

  it('produces 12 characters without i, l, o and u', () => {
    let ids = Array.from({ length: 200 }, (_, occurrence) =>
      createMutantId({ ...BASE, occurrence }),
    )

    expect(ids.every(id => ID_SHAPE.test(id))).toBe(true)
    expect(ids.some(id => LETTERS_IL.test(id) || LETTERS_OU.test(id))).toBe(
      false,
    )
    let unique = new Set(ids)

    expect(unique.size).toBe(200)
  })

  it.each([
    ['path', { path: 'src/other.ts' }],
    ['scope', { scope: 'subtract' }],
    ['mutator', { mutator: 'string-literal' }],
    ['original', { original: 'a  + b' }],
    ['replacement', { replacement: 'a * b' }],
    ['occurrence', { occurrence: 2 }],
  ])('changes with the %s', (_name, changes) => {
    expect(createMutantId({ ...BASE, ...changes })).not.toBe(
      createMutantId(BASE),
    )
  })

  it('keeps the parts apart, so moving text between them changes the id', () => {
    expect(
      createMutantId({ ...BASE, replacement: ' b', original: 'a +' }),
    ).not.toBe(createMutantId({ ...BASE, replacement: ' + b', original: 'a' }))
  })
})
