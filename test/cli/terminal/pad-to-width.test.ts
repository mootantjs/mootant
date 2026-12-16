import { describe, expect, it } from 'vitest'

import { padToWidth } from '../../../cli/terminal/pad-to-width'

/**
 * The escape character, U+001B, which starts the escape codes of a terminal.
 */
const ESCAPE = '\u{1B}'

describe('padToWidth', () => {
  it('pads by columns, counting wide characters as two and colors as none', () => {
    expect(padToWidth('ab', 4)).toBe('ab  ')
    expect(padToWidth('大', 4)).toBe('大  ')
    expect(padToWidth(`${ESCAPE}[1ma${ESCAPE}[22m`, 2)).toBe(
      `${ESCAPE}[1ma${ESCAPE}[22m `,
    )
  })

  it('leaves text as wide as the width or wider as is', () => {
    expect(padToWidth('abc', 2)).toBe('abc')
  })
})
