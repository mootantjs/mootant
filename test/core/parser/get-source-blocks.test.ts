import { describe, expect, it } from 'vitest'

import { getSourceBlocks } from '../../../core/parser/get-source-blocks'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * The paragraph separator, U+2029, which ends a line of JavaScript.
 */
const PARAGRAPH_SEPARATOR = '\u{2029}'

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

describe('getSourceBlocks', () => {
  it.each([
    ['src/a.ts', { sourceType: 'unambiguous', lang: 'ts' }],
    ['src/a.cjs', { sourceType: 'commonjs', lang: 'jsx' }],
  ])('keeps the whole text of %s as one program', (file, options) => {
    let source = '#!/usr/bin/env node\nlet a = 1'

    expect(getSourceBlocks(file, source)).toStrictEqual([
      {
        length: source.length,
        topLevelReturn: false,
        typeParameters: [],
        text: source,
        options,
      },
    ])
  })

  it('blanks everything around each script block of a component', () => {
    let source = [
      '<template>',
      '  <p>{{ a + 1 }}</p>',
      '</template>',
      '<script>export default {}</script>',
      '<script setup lang="ts" generic="T">',
      'let a = 1',
      '</script>',
    ].join('\n')

    expect(getSourceBlocks('src/App.vue', source)).toStrictEqual([
      {
        text: [
          ' '.repeat(10),
          ' '.repeat(20),
          ' '.repeat(11),
          `${' '.repeat(8)}export default {}${' '.repeat(9)}`,
          ' '.repeat(36),
          ' '.repeat(9),
          ' '.repeat(9),
        ].join('\n'),
        options: { sourceType: 'module', lang: 'js' },
        topLevelReturn: false,
        typeParameters: [],
        length: 69,
      },
      {
        text: [
          ' '.repeat(10),
          ' '.repeat(20),
          ' '.repeat(11),
          ' '.repeat(34),
          ' '.repeat(36),
          'let a = 1',
          ' '.repeat(9),
        ].join('\n'),
        options: { sourceType: 'module', lang: 'ts' },
        typeParameters: ['T'],
        topLevelReturn: false,
        length: 126,
      },
    ])
  })

  it('keeps line terminators, a byte order mark and the length of surrogate pairs', () => {
    let source = `${BYTE_ORDER_MARK}<p>😀\r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}</p>\r\n<script>let a = '😀'</script>`

    let [block] = getSourceBlocks('src/Card.svelte', source)

    expect(block!.text).toBe(
      `${BYTE_ORDER_MARK}     \r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}    \r\n        let a = '😀'         `,
    )
    expect(block!.text).toHaveLength(source.length)
  })

  it('accepts a top-level return in an Astro frontmatter only', () => {
    let source = ['---', 'return 1', '---', '<script>let a = 1</script>'].join(
      '\n',
    )

    expect(
      getSourceBlocks('src/index.astro', source).map(block => [
        block.topLevelReturn,
        block.options.lang,
      ]),
    ).toStrictEqual([
      [true, 'ts'],
      [false, 'ts'],
    ])
  })

  it('returns no program for a component without scripts', () => {
    expect(getSourceBlocks('src/App.vue', '<template />')).toStrictEqual([])
  })
})
