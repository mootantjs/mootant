import { describe, expect, it } from 'vitest'

import { collapseLineBreaks } from '../../../cli/report/collapse-line-breaks'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * The paragraph separator, U+2029, which ends a line of JavaScript.
 */
const PARAGRAPH_SEPARATOR = '\u{2029}'

describe('collapseLineBreaks', () => {
  it.each([
    { given: 'a line feed', expected: 'a⏎b', text: 'a\nb' },
    {
      given: 'a carriage return and line feed',
      expected: 'a⏎b',
      text: 'a\r\nb',
    },
    { given: 'a carriage return', expected: 'a⏎b', text: 'a\rb' },
    {
      text: `a${LINE_SEPARATOR}b`,
      given: 'a line separator',
      expected: 'a⏎b',
    },
    {
      text: `a${PARAGRAPH_SEPARATOR}b`,
      given: 'a paragraph separator',
      expected: 'a⏎b',
    },
  ])('marks $given', ({ expected, text }) => {
    expect(collapseLineBreaks(text)).toBe(expected)
  })

  it('takes the whitespace around a line break and blank lines with it', () => {
    expect(collapseLineBreaks('notify(\n  total,\n  base,\n)')).toBe(
      'notify(⏎total,⏎base,⏎)',
    )
    expect(collapseLineBreaks('a  \n\n\t  b')).toBe('a⏎b')
    expect(collapseLineBreaks('\n  a\n')).toBe('⏎a⏎')
  })

  it('keeps a text on one line as it is', () => {
    expect(collapseLineBreaks('a  =\tb')).toBe('a  =\tb')
  })

  it('reads a long run of spaces once', () => {
    let text = `a${' '.repeat(500_000)}b`

    expect(collapseLineBreaks(text)).toBe(text)
  })
})
