import { describe, expect, it } from 'vitest'

import { findJsxBraceStarts } from '../../../core/instrument/find-jsx-brace-starts'

/**
 * Byte order mark at the start of a text read as UTF-8.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

describe('findJsxBraceStarts', () => {
  it('finds the quoted values of JSX attributes', () => {
    let source = `x = <a b="c" d={'e'} f=<g /> h i:j='k' />`

    expect([...findJsxBraceStarts('example.tsx', source)]).toStrictEqual([
      source.indexOf('"c"'),
      source.indexOf("'k'"),
    ])
  })

  it('includes direct child elements and fragments but no values already in braces', () => {
    let source = '<form><><input />{ok && <label />}</>text{more}</form>'

    expect([...findJsxBraceStarts('example.jsx', source)]).toStrictEqual([
      source.indexOf('<>'),
      source.indexOf('<input'),
    ])
  })

  it('finds the values of every script block of a component', () => {
    let source = [
      '<script lang="tsx">',
      'export let a = <b c="d" />',
      '</script>',
      '<script setup lang="tsx">',
      "let e = <f g='h' />",
      '</script>',
    ].join('\n')

    expect([...findJsxBraceStarts('Example.vue', source)]).toStrictEqual([
      source.indexOf('"d"'),
      source.indexOf("'h'"),
    ])
  })

  it('counts offsets after a byte order mark', () => {
    expect([
      ...findJsxBraceStarts('example.tsx', `${BYTE_ORDER_MARK}x = <a b="c" />`),
    ]).toStrictEqual([10])
  })

  it('throws when the text does not parse', () => {
    expect(() => findJsxBraceStarts('example.tsx', 'let =')).toThrow(
      'The original text of example.tsx does not parse.',
    )
  })
})
