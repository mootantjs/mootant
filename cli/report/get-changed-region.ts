import type { ListReportMutant } from '../../types/report/list-report-mutant'
import type { createGitLocator } from './create-git-locator'

/**
 * Line terminators of ECMAScript, which report positions count: CRLF, CR, LF,
 * U+2028 and U+2029.
 */
const LINE_BREAK_PATTERN = /\r\n?|[\n\u{2028}\u{2029}]/u

/**
 * Part of the source a mutant changes, as 1-based lines and UTF-16 columns.
 */
interface ChangedRegion {
  /**
   * Column just past the last changed character.
   */
  endColumn: number

  /**
   * Line of the position just past the last changed character.
   */
  endLine: number

  /**
   * Column of the first changed character.
   */
  column: number

  /**
   * Line of the first changed character.
   */
  line: number
}

/**
 * Finds the part of the source a mutant changes, where the text reports show
 * it, on the lines git counts, which GitHub shows: its focus when it has one,
 * such as a removed array element rather than the comma before it, otherwise
 * its range. The end of a focus is counted from its text, over the same line
 * terminators as report positions, and both ends then move to the lines of git
 * (`createGitLocator`).
 *
 * @param mutant - Mutant with its file, its range and its focus.
 * @param locate - Mover of report positions to the lines of git.
 * @returns Start of the change and the position just past its end.
 */
export function getChangedRegion(
  mutant: Pick<
    ListReportMutant,
    'endColumn' | 'endLine' | 'column' | 'focus' | 'line' | 'file'
  >,
  locate: ReturnType<typeof createGitLocator>,
): ChangedRegion {
  let start = mutant.focus ?? mutant
  let end = { column: mutant.endColumn, line: mutant.endLine }
  if (mutant.focus !== undefined) {
    let lines = mutant.focus.original.split(LINE_BREAK_PATTERN)
    let last = lines.at(-1)!
    end = {
      column:
        lines.length === 1 ?
          mutant.focus.column + last.length
        : last.length + 1,
      line: mutant.focus.line + lines.length - 1,
    }
  }
  let first = locate(mutant.file, { column: start.column, line: start.line })
  let after = locate(mutant.file, end)
  return {
    endColumn: after.column,
    column: first.column,
    endLine: after.line,
    line: first.line,
  }
}
