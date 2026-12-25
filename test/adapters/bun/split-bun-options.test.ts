import { describe, expect, it } from 'vitest'

import { splitBunOptions } from '../../../adapters/bun/split-bun-options'

describe('splitBunOptions', () => {
  it.each<[string, string[]]>([
    ['', []],
    ['  --smol \t\n', ['--smol']],
    ['--conditions=x --smol', ['--conditions=x', '--smol']],
    ['--preload ./user.ts', ['--preload', './user.ts']],
    ['-r ./user.ts', ['-r', './user.ts']],
  ])('splits %j at its spaces', (text, words) => {
    expect(splitBunOptions(text)).toStrictEqual(words)
  })

  it.each<[string, string[]]>([
    ['--preload="./a b.ts" -u', ['--preload="./a b.ts"', '-u']],
    ["--title 'a b' --smol", ["--title 'a b'", '--smol']],
    ['--title="a b', ['--title="a b']],
    ["--define=a='b c'", ["--define=a='b", 'c']],
    [String.raw`--preload=a\ b`, ['--preload=a\\', 'b']],
  ])(
    'keeps the quotes of a word that starts with two dashes and ends it at the quote that closes its value, as in %j',
    (text, words) => {
      expect(splitBunOptions(text)).toStrictEqual(words)
    },
  )

  it.each<[string, string[]]>([
    ['"--preload=./a b.ts"', ['--preload=./a b.ts']],
    [`a'b c'"d e"`, ['ab cd e']],
    [String.raw`a\ b\"c`, ['a b"c']],
    [String.raw`"a\"b" c`, ['a"b', 'c']],
    [`"it's"`, ["it's"]],
    ['a\\', ['a']],
    ['"a b', ['a b']],
  ])(
    'takes the quotes and the backslashes out of any other word, as in %j',
    (text, words) => {
      expect(splitBunOptions(text)).toStrictEqual(words)
    },
  )
})
