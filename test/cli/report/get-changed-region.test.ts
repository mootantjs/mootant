import { describe, expect, it } from 'vitest'

import type { ListReportFocus } from '../../../types/report/list-report-focus'

import { createGitLocator } from '../../../cli/report/create-git-locator'
import { getChangedRegion } from '../../../cli/report/get-changed-region'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * Locator of no file, which keeps every position as reports count it.
 */
const KEEP_POSITIONS = createGitLocator([])

/**
 * Builds a mutant whose range starts on line 2 at the comma before an element
 * and ends on line 3, with a focus at line 3, column 3.
 *
 * @param original - Text of the focus.
 * @returns Range and focus of the mutant.
 */
function createRemoval(original: string): {
  focus: ListReportFocus
  endColumn: number
  endLine: number
  column: number
  file: string
  line: number
} {
  return {
    focus: {
      end: 20 + original.length,
      replacement: '',
      start: 20,
      column: 3,
      original,
      line: 3,
    },
    file: 'src/a.ts',
    endColumn: 8,
    endLine: 3,
    column: 8,
    line: 2,
  }
}

describe('getChangedRegion', () => {
  it('takes the range of a mutant without a focus', () => {
    expect(
      getChangedRegion(
        { file: 'src/a.ts', endColumn: 4, endLine: 15, column: 19, line: 13 },
        KEEP_POSITIONS,
      ),
    ).toStrictEqual({ endColumn: 4, endLine: 15, column: 19, line: 13 })
  })

  it('takes the focus of a mutant, its end counted from its text', () => {
    expect(
      getChangedRegion(createRemoval('b: 2'), KEEP_POSITIONS),
    ).toStrictEqual({
      endColumn: 7,
      endLine: 3,
      column: 3,
      line: 3,
    })
  })

  it.each([
    ['\n', 'a: {\n    x: 1\n  }'],
    ['\r\n', 'a: {\r\n    x: 1\r\n  }'],
    ['\r', 'a: {\r    x: 1\r  }'],
    ['U+2028', `a: {${LINE_SEPARATOR}    x: 1${LINE_SEPARATOR}  }`],
  ])(
    'ends a focus that spans lines after its last line, its lines ended by %s',
    (_, original) => {
      expect(
        getChangedRegion(createRemoval(original), KEEP_POSITIONS),
      ).toStrictEqual({
        endColumn: 4,
        endLine: 5,
        column: 3,
        line: 3,
      })
    },
  )

  it('moves both ends to the lines git counts', () => {
    let locate = createGitLocator([
      { source: `x${LINE_SEPARATOR}\n  b: 2\n`, file: 'src/a.ts' },
    ])

    expect(getChangedRegion(createRemoval('b: 2'), locate)).toStrictEqual({
      endColumn: 7,
      endLine: 2,
      column: 3,
      line: 2,
    })
  })

  it('gives an empty focus, an insertion, no width', () => {
    expect(getChangedRegion(createRemoval(''), KEEP_POSITIONS)).toStrictEqual({
      endColumn: 3,
      endLine: 3,
      column: 3,
      line: 3,
    })
  })
})
