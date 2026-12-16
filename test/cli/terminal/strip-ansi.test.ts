import { describe, expect, it } from 'vitest'

import { stripAnsi } from '../../../cli/terminal/strip-ansi'

/**
 * The escape character, U+001B, which starts the escape codes of a terminal.
 */
const ESCAPE = '\u{1B}'

describe('stripAnsi', () => {
  it.each([
    {
      /* Cspell:disable-next-line */
      input: `${ESCAPE}[31mred${ESCAPE}[0m text`,
      description: 'a single color code',
      expected: 'red text',
    },
    {
      /* Cspell:disable-next-line */
      input: `pre ${ESCAPE}[32mgreen${ESCAPE}[0m mid ${ESCAPE}[1;31mbold-red${ESCAPE}[0m post`,
      description: 'several color codes, one with combined parameters',
      expected: 'pre green mid bold-red post',
    },
  ])('removes $description', ({ expected, input }) => {
    expect(stripAnsi(input)).toBe(expected)
  })

  it.each([
    { description: 'plain text', input: 'plain content' },
    {
      description: 'text whose square brackets start no escape code',
      input: 'build (matrix[0], [node 22])',
    },
  ])('keeps $description intact', ({ input }) => {
    expect(stripAnsi(input)).toBe(input)
  })

  it('keeps an escape sequence without parameters that is not a color code', () => {
    let input = `text ${ESCAPE}[x tail`

    expect(stripAnsi(input)).toBe(input)
  })
})
