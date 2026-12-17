import { describe, expect, it } from 'vitest'

import { getGitLineStarts } from '../../../core/text/get-git-line-starts'

/**
 * The line separator, U+2028, which ends a line of JavaScript but not of git.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * The paragraph separator, U+2029, which ends a line of JavaScript but not of
 * git.
 */
const PARAGRAPH_SEPARATOR = '\u{2029}'

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

describe('getGitLineStarts', () => {
  it.each([
    ['an empty text', '', [0]],
    ['a single line', 'let a = 1', [0]],
    ['LF', 'a\nb\nc', [0, 2, 4]],
    ['CRLF', 'a\r\nb\r\nc', [0, 3, 6]],
    ['a trailing line feed', 'a\n', [0, 2]],
    ['CR', 'a\rb\rc', [0]],
    ['U+2028 and U+2029', `a${LINE_SEPARATOR}b${PARAGRAPH_SEPARATOR}c`, [0]],
    ['mixed terminators', `a\r\n\rb\n${LINE_SEPARATOR}`, [0, 3, 6]],
  ])('returns the line starts of %s', (_description, text, expected) => {
    expect(getGitLineStarts(text)).toStrictEqual(expected)
  })

  it('starts the first line after a byte order mark', () => {
    expect(getGitLineStarts(`${BYTE_ORDER_MARK}a\nb`)).toStrictEqual([1, 3])
  })
})
