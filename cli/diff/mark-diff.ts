import type { ListReportFocus } from '../../types/report/list-report-focus'
import type { ListReportDiff } from '../../types/report/list-report-diff'

import { splitGraphemes } from '../terminal/get-display-width'
import { narrowChange } from './narrow-change'
import { getDiffEdit } from './get-diff-edit'

/**
 * Line terminator: CRLF, CR, LF, U+2028 or U+2029, as source lines are split.
 */
const LINE_TERMINATOR_PATTERN = /\r\n|[\n\r\u{2028}\u{2029}]/u

/**
 * Source lines of a mutant before and after it is applied, with the changed
 * characters marked.
 */
export interface MarkedDiff {
  /**
   * Lines as read.
   */
  before: MarkedGrapheme[][]

  /**
   * Lines with the mutant applied.
   */
  after: MarkedGrapheme[][]

  /**
   * Whether the first line of both sides is cut at its start.
   */
  cutStart: boolean

  /**
   * Whether the last line of both sides is cut at its end.
   */
  cutEnd: boolean
}

/**
 * Character of a source line, as people see it, and whether a mutant changes
 * it.
 */
export interface MarkedGrapheme {
  /**
   * Whether the character belongs to the changed part.
   */
  changed: boolean

  /**
   * One grapheme.
   */
  text: string
}

/**
 * Marks the characters a mutant changes in its source lines, which are those of
 * its focus when the focus is the whole change and those of its range otherwise
 * (see `getDiffEdit`). With a focus that the replacement applies as it is, the
 * focus is marked, such as the edited part of a regular expression; otherwise
 * the part of the shown focus or range that differs, widened to whole words and
 * operators, so `a ?? B` and `a || b` mark `??` and `||` rather than the whole
 * expression. Columns count from the start of the line, so a line cut at its
 * start shifts them.
 *
 * @param mutant - Mutant with its position and source lines.
 * @param mutant.before - Source lines before the mutant.
 * @param mutant.after - Source lines after the mutant.
 * @param mutant.cutStart - Code units left out at the start of the first line.
 * @param mutant.cutEnd - Code units left out at the end of the last line.
 * @param mutant.replacement - Text written in place of `original`.
 * @param mutant.original - Source text the mutant replaces.
 * @param mutant.start - Offset of the first replaced character.
 * @param mutant.end - Offset just past the last replaced character.
 * @param mutant.column - 1-based column of the first replaced character.
 * @param mutant.endColumn - 1-based column past the last replaced character.
 * @param mutant.line - 1-based line of the first replaced character.
 * @param mutant.focus - Part of the range the change amounts to, if any.
 * @returns Lines with the changed characters marked.
 */
export function markDiff(
  mutant: {
    focus?: ListReportFocus
    replacement: string
    endColumn: number
    original: string
    column: number
    start: number
    line: number
    end: number
  } & ListReportDiff,
): MarkedDiff {
  let { cutStart, cutEnd, focus } = mutant
  let shown =
    focus && getDiffEdit(mutant) !== mutant ?
      { endColumn: getEndColumn(focus), ...focus }
    : mutant
  let before = mutant.before.join('\n')
  let after = mutant.after.join('\n')
  let start = shown.column - 1 - cutStart
  let lastCut = mutant.before.length === 1 ? cutStart : 0
  let trail = mutant.before.at(-1)!.length - (shown.endColumn - 1 - lastCut)
  let ranges = {
    replacementEnd: after.length - trail,
    originalEnd: before.length - trail,
  }
  let narrow = true
  if (focus) {
    let focusStart =
      mutant.before
        .slice(0, focus.line - shown.line)
        .reduce((offset, text) => offset + text.length + 1, 0) +
      focus.column -
      1 -
      (focus.line === shown.line ? cutStart : 0)
    let focusEnd = focusStart + focus.original.length
    if (
      after ===
      `${before.slice(0, focusStart)}${focus.replacement}${before.slice(focusEnd)}`
    ) {
      start = focusStart
      ranges = {
        replacementEnd: focusStart + focus.replacement.length,
        originalEnd: focusEnd,
      }
      narrow = false
    }
  }
  let lead = splitGraphemes(before.slice(0, start))
  let removed = splitGraphemes(before.slice(start, ranges.originalEnd))
  let added = splitGraphemes(after.slice(start, ranges.replacementEnd))
  let rest = splitGraphemes(before.slice(ranges.originalEnd))
  let originalGraphemes = [...lead, ...removed, ...rest]
  let replacementGraphemes = [...lead, ...added, ...rest]
  let part = {
    replacementEnd: lead.length + added.length,
    originalEnd: lead.length + removed.length,
    start: lead.length,
  }
  if (narrow) {
    part = narrowChange(originalGraphemes, replacementGraphemes, part)
  }
  return {
    after: splitLines(replacementGraphemes, part.start, part.replacementEnd),
    before: splitLines(originalGraphemes, part.start, part.originalEnd),
    cutStart: cutStart > 0,
    cutEnd: cutEnd > 0,
  }
}

/**
 * Splits graphemes into lines at line feeds, marking the ones in a range.
 *
 * @param graphemes - Graphemes of the lines joined with line feeds.
 * @param start - Index of the first changed grapheme.
 * @param end - Index just past the last changed grapheme.
 * @returns Marked lines without the line feeds.
 */
function splitLines(
  graphemes: readonly string[],
  start: number,
  end: number,
): MarkedGrapheme[][] {
  let lines: MarkedGrapheme[][] = [[]]
  for (let [index, text] of graphemes.entries()) {
    if (text === '\n') {
      lines.push([])
    } else {
      lines.at(-1)!.push({ changed: index >= start && index < end, text })
    }
  }
  return lines
}

/**
 * Finds the column just past the last character of a focus, from its position
 * and its text, over the line breaks the source lines are split at.
 *
 * @param focus - Focus of a mutant.
 * @returns 1-based column past its last character on its last line.
 */
function getEndColumn(focus: ListReportFocus): number {
  let lines = focus.original.split(LINE_TERMINATOR_PATTERN)
  return (lines.length === 1 ? focus.column : 1) + lines.at(-1)!.length
}
