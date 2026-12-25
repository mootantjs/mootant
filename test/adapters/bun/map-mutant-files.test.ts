import { describe, expect, it } from 'vitest'

import { mapMutantFiles } from '../../../adapters/bun/map-mutant-files'

describe('mapMutantFiles', () => {
  it('finds the file of each mutant in switched scripts and templates', () => {
    let script = 'x("0a1b2c3d4e5f") ? 1 : x("zzzzzzzzzzzz") ? 2 : 3'
    let template = '<p v-if="x(`111111111111`) ? a : b" />'

    expect(
      mapMutantFiles([
        { switched: script, file: '/p/a.ts', original: '' },
        { switched: template, file: '/p/b.vue', original: '' },
        { file: '/p/c.ts', original: '', switched: '' },
      ]),
    ).toStrictEqual(
      new Map([
        ['111111111111', '/p/b.vue'],
        ['0a1b2c3d4e5f', '/p/a.ts'],
        ['zzzzzzzzzzzz', '/p/a.ts'],
      ]),
    )
  })

  it.each([
    'x("0a1b2c3d4e5")',
    'x("0a1b2c3d4e5f6")',
    'x("0A1B2C3D4E5F")',
    "x('0a1b2c3d4e5f')",
    'x("0a1b2c3d4e5f`)',
  ])('finds none in %s', switched => {
    expect(
      mapMutantFiles([{ file: '/p/a.ts', original: '', switched }]),
    ).toStrictEqual(new Map())
  })
})
