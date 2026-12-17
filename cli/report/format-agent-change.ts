import { formatChange } from '../diff/format-change'
import { getSymbols } from '../terminal/get-symbols'

/**
 * Line terminator of ECMAScript, a carriage return with the line feed after it
 * as one.
 */
const LINE_BREAK_PATTERN = /\r\n|[\n\r\u{2028}\u{2029}]/gu

/**
 * Spaces at the start or the end of a text. Spaces before the end match only
 * from the first of their run, so that a long run inside the text is read
 * once.
 */
const EDGE_SPACES_PATTERN = /^ +|(?<! ) +$/gu

/**
 * Mark an agent report writes in place of a line break.
 */
const LINE_BREAK_MARK = '⏎'

/**
 * Mark an agent report writes for a side of a change without text.
 */
const EMPTY_MARK = '∅'

/**
 * Mark an agent report writes in place of a space at the start or the end of a
 * side, which the line would hide.
 */
const SPACE_MARK = '␣'

/**
 * Formats a change for the agent report as the text report does
 * (`formatChange`): `original → replacement` on one line, what changed in view
 * with up to 60 columns a side and `…` where text is cut. Unlike the text
 * report, it keeps the whitespace of the sides as it is: each line break shows
 * as `⏎`, each space at the start or the end of a side as `␣` and a side
 * without text as `∅`.
 *
 * @param entry - Original and replacement texts of a mutant or skipped
 *   candidate, or of its focus.
 * @returns The change on one line.
 */
export function formatAgentChange(entry: {
  replacement: string
  original: string
}): string {
  let { ellipsis, arrow } = getSymbols(true)
  return formatChange(
    {
      replacement: markWhitespace(entry.replacement),
      original: markWhitespace(entry.original),
    },
    { keepWhitespace: true, empty: EMPTY_MARK, ellipsis, arrow },
  )
}

/**
 * Marks the whitespace that a side printed on one line would lose or hide: line
 * breaks and the spaces at its start and end.
 *
 * @param text - Original or replacement text.
 * @returns The text on one line.
 */
function markWhitespace(text: string): string {
  return text
    .replaceAll(LINE_BREAK_PATTERN, LINE_BREAK_MARK)
    .replaceAll(EDGE_SPACES_PATTERN, spaces => SPACE_MARK.repeat(spaces.length))
}
