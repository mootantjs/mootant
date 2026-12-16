import { describe, expect, it } from 'vitest'

import { encodePatternText } from '../../../core/regex/encode-pattern-text'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * The paragraph separator, U+2029, which ends a line of JavaScript.
 */
const PARAGRAPH_SEPARATOR = '\u{2029}'

/**
 * The null character, U+0000, which a digit after it keeps from being written
 * as `\0`.
 */
const NULL_CHARACTER = '\u{0}'

/**
 * The high surrogate of 😀, U+D83D, when it stands alone.
 */
const HIGH_SURROGATE = '\u{D83D}'

/**
 * The low surrogate of 😀, U+DE00, when it stands alone.
 */
const LOW_SURROGATE = '\u{DE00}'

describe('encodePatternText', () => {
  it.each(['literal', 'raw', 'string', 'template'] as const)(
    'keeps plain text in the %s form',
    form => {
      expect(encodePatternText('a+[^]', form, "'")).toBe('a+[^]')
    },
  )

  it.each<[string, string, string]>([
    [String.raw`\d`, "'", String.raw`\\d`],
    ['a\'b"', "'", String.raw`a\'b"`],
    ['a\'b"', '"', String.raw`a'b\"`],
    [
      `\n\r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}`,
      "'",
      String.raw`\n\r\u2028\u2029`,
    ],
    ['$`', "'", '$`'],
    [`${NULL_CHARACTER}1`, "'", String.raw`\x001`],
  ])('writes %o in a string quoted with %s as %o', (text, quote, expected) => {
    expect(encodePatternText(text, 'string', quote)).toBe(expected)
  })

  it.each([
    [String.raw`\d`, String.raw`\\d`],
    ['`', '\\`'],
    [`\${a}`, `\\\${a}`],
    ['$a', '$a'],
    ['\'"\n', '\'"\n'],
    ['\r', String.raw`\r`],
    [`${NULL_CHARACTER}1`, String.raw`\x001`],
  ])('writes %o in a template as %o', (text, expected) => {
    expect(encodePatternText(text, 'template', '`')).toBe(expected)
  })

  it.each(['literal', 'raw'] as const)(
    'keeps backslashes and quotes in the %s form',
    form => {
      expect(encodePatternText(String.raw`\d'"\``, form, '/')).toBe(
        String.raw`\d'"\``,
      )
    },
  )

  it.each(['literal', 'raw', 'string', 'template'] as const)(
    'escapes a lone surrogate and keeps a pair in the %s form',
    form => {
      expect(
        encodePatternText(`${HIGH_SURROGATE}😀${LOW_SURROGATE}`, form, "'"),
      ).toBe(`${String.raw`\uD83D`}😀${String.raw`\uDE00`}`)
    },
  )

  it.each(['literal', 'raw'] as const)(
    'replaces an identity escape of a lone surrogate in the %s form',
    form => {
      expect(
        encodePatternText(
          `\\${HIGH_SURROGATE}a\\\\${LOW_SURROGATE}`,
          form,
          '/',
        ),
      ).toBe(String.raw`\uD83Da\\\uDE00`)
    },
  )

  it.each(['string', 'template'] as const)(
    'keeps the backslash before a lone surrogate in the %s form',
    form => {
      expect(encodePatternText(`\\${HIGH_SURROGATE}`, form, "'")).toBe(
        String.raw`\\\uD83D`,
      )
    },
  )
})
