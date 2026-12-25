import { describe, expect, it } from 'vitest'

import { expandBraces } from '../../../adapters/shared/expand-braces'
import { KEPT } from '../../../adapters/shared/kept'

describe('expandBraces', () => {
  it.each([
    ['src/{a,b}/*.ts', ['src/a/*.ts', 'src/b/*.ts']],
    ['{src,../shared}/*.ts', ['src/*.ts', '../shared/*.ts']],
    ['{a,b{1,2}}.ts', ['a.ts', 'b1.ts', 'a.ts', 'b2.ts']],
    ['{src,../lib{1..2}}/*.ts', ['src/*.ts', '../lib{1..2}/*.ts']],
    ['{,a}/b', ['/b', 'a/b']],
    ['{1..3}/{a}/{}', ['{1..3}/{a}/{}']],
    ['src/*.ts', ['src/*.ts']],
    [`${KEPT}{a,b}/{c,d}.ts`, [`${KEPT}{a,b}/c.ts`, `${KEPT}{a,b}/d.ts`]],
    [`${KEPT}\${a,b}`, [`${KEPT}$a`, `${KEPT}$b`]],
    [`\${A,,}/{a,b}`, [`\${A,,}/a`, `\${A,,}/b`]],
  ])(
    'gives a word for each member of the lists in %j, but for what quotes keep and for a variable',
    (word, words) => {
      expect(expandBraces(word)).toStrictEqual(words)
    },
  )
})
