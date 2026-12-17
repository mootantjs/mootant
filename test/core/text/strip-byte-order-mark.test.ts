import { describe, expect, it } from 'vitest'

import { stripByteOrderMark } from '../../../core/text/strip-byte-order-mark'

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

describe('stripByteOrderMark', () => {
  it('removes one byte order mark from the start of a text', () => {
    expect(stripByteOrderMark(`${BYTE_ORDER_MARK}{}`)).toBe('{}')
    expect(stripByteOrderMark(`${BYTE_ORDER_MARK}${BYTE_ORDER_MARK}{}`)).toBe(
      `${BYTE_ORDER_MARK}{}`,
    )
  })

  it.each([
    ['an empty text', ''],
    ['a text without a mark', '{}'],
    ['a mark that does not start the text', `{"a":"${BYTE_ORDER_MARK}"}`],
  ])('keeps %s', (_description, text) => {
    expect(stripByteOrderMark(text)).toBe(text)
  })
})
