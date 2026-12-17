import { describe, expect, it } from 'vitest'

import { createGitLocator } from '../../../cli/report/create-git-locator'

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

describe('createGitLocator', () => {
  it.each([
    ['line feeds', 'let a = 1\nlet b = 2\n'],
    ['CRLF', 'let a = 1\r\nlet b = 2\r\n'],
  ])('keeps the positions of a file whose lines end with %s', (_, source) => {
    let locate = createGitLocator([{ file: 'src/a.ts', source }])

    expect(locate('src/a.ts', { column: 5, line: 2 })).toStrictEqual({
      column: 5,
      line: 2,
    })
  })

  it.each([
    ['a lone carriage return', '\r'],
    ['U+2028', LINE_SEPARATOR],
    ['U+2029', PARAGRAPH_SEPARATOR],
  ])(
    'moves the positions after %s to the lines of git, columns counted from the line feed before them',
    (_, separator) => {
      let locate = createGitLocator([
        {
          source: `let a = '${separator}', b = c\nlet d = e\n`,
          file: 'src/a.ts',
        },
      ])

      expect(locate('src/a.ts', { column: 1, line: 1 })).toStrictEqual({
        column: 1,
        line: 1,
      })
      expect(locate('src/a.ts', { column: 4, line: 2 })).toStrictEqual({
        column: 14,
        line: 1,
      })
      expect(locate('src/a.ts', { column: 5, line: 3 })).toStrictEqual({
        column: 5,
        line: 2,
      })
    },
  )

  it('counts columns after a byte order mark as report positions do', () => {
    let locate = createGitLocator([
      {
        source: `${BYTE_ORDER_MARK}let a${LINE_SEPARATOR} = b\n`,
        file: 'src/a.ts',
      },
    ])

    expect(locate('src/a.ts', { column: 1, line: 1 })).toStrictEqual({
      column: 1,
      line: 1,
    })
    expect(locate('src/a.ts', { column: 2, line: 2 })).toStrictEqual({
      column: 8,
      line: 1,
    })
  })

  it('keeps the positions of a file that could not be read or is not listed', () => {
    let locate = createGitLocator([{ file: 'src/a.ts', source: null }])

    expect(locate('src/a.ts', { column: 3, line: 4 })).toStrictEqual({
      column: 3,
      line: 4,
    })
    expect(locate('src/b.ts', { column: 3, line: 4 })).toStrictEqual({
      column: 3,
      line: 4,
    })
  })
})
