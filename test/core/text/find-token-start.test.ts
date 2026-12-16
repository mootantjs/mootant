import { describe, expect, it } from 'vitest'

import { findTokenStart } from '../../../core/text/find-token-start'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * The no-break space, U+00A0, which JavaScript reads as whitespace.
 */
const NO_BREAK_SPACE = '\u{A0}'

/**
 * The Ogham space mark, U+1680, which JavaScript reads as whitespace.
 */
const OGHAM_SPACE_MARK = '\u{1680}'

/**
 * The en quad, U+2000, the first space of the range up to U+200A.
 */
const EN_QUAD = '\u{2000}'

/**
 * The hair space, U+200A, the last space of the range from U+2000.
 */
const HAIR_SPACE = '\u{200A}'

/**
 * The narrow no-break space, U+202F, which JavaScript reads as whitespace.
 */
const NARROW_NO_BREAK_SPACE = '\u{202F}'

/**
 * The medium mathematical space, U+205F, which JavaScript reads as whitespace.
 */
const MEDIUM_MATHEMATICAL_SPACE = '\u{205F}'

/**
 * The ideographic space, U+3000, which JavaScript reads as whitespace.
 */
const IDEOGRAPHIC_SPACE = '\u{3000}'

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

describe('findTokenStart', () => {
  it.each([
    ['a tab', '\t'],
    ['a vertical tab', '\v'],
    ['a form feed', '\f'],
    ['a space', ' '],
    ['a no-break space', NO_BREAK_SPACE],
    ['a byte order mark', BYTE_ORDER_MARK],
    ['an Ogham space mark', OGHAM_SPACE_MARK],
    ['an en quad', EN_QUAD],
    ['a hair space', HAIR_SPACE],
    ['a narrow no-break space', NARROW_NO_BREAK_SPACE],
    ['a medium mathematical space', MEDIUM_MATHEMATICAL_SPACE],
    ['an ideographic space', IDEOGRAPHIC_SPACE],
    ['a line feed', '\n'],
    ['a carriage return', '\r'],
    ['a line separator', LINE_SEPARATOR],
    ['a paragraph separator', PARAGRAPH_SEPARATOR],
  ])('skips %s', (_description, space) => {
    let { parsed } = createTestFile(`a${space}+ b`, 'example.js')

    expect(findTokenStart(parsed, 1, parsed.text.length)).toBe(2)
  })

  it.each([
    ['a block comment', 'a /* + */ - b', 10],
    ['consecutive comments', 'a /* + *//* - */* b', 16],
    ['a line comment', ['a // +', '- b'].join('\n'), 7],
    ['a comment right at the start', 'a/* + */-b', 8],
  ])('skips %s', (_description, source, expected) => {
    let { parsed } = createTestFile(source, 'example.js')

    expect(findTokenStart(parsed, 1, parsed.text.length)).toBe(expected)
  })

  it('skips parentheses', () => {
    let { parsed } = createTestFile('((a)) += 1', 'example.js')

    expect(findTokenStart(parsed, 3, parsed.text.length)).toBe(6)
  })

  it('returns the start offset when it is a token', () => {
    let { parsed } = createTestFile('a + b', 'example.js')

    expect(findTokenStart(parsed, 2, 5)).toBe(2)
  })

  it.each([
    { description: 'only white space', source: 'a  + b', start: 1, end: 3 },
    {
      description: 'only a comment',
      source: 'a /* c */ + b',
      start: 1,
      end: 10,
    },
    { description: 'nothing', source: 'a + b', start: 2, end: 2 },
  ])('returns -1 for a range with $description', ({ source, start, end }) => {
    expect(
      findTokenStart(createTestFile(source, 'example.js').parsed, start, end),
    ).toBe(-1)
  })

  it('does not look past the end of the range', () => {
    let { parsed } = createTestFile('a /* c */ + b', 'example.js')

    expect(findTokenStart(parsed, 1, 5)).toBe(-1)
  })
})
