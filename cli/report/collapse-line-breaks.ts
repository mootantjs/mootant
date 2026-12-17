/**
 * Run of whitespace characters.
 */
const WHITESPACE_PATTERN = /\s+/gu

/**
 * Line terminator of ECMAScript.
 */
const LINE_BREAK_PATTERN = /[\n\r\u{2028}\u{2029}]/u

/**
 * Mark an agent report writes in place of a line break.
 */
const LINE_BREAK_MARK = '⏎'

/**
 * Puts a text on one line for the agent report, which keeps one record per
 * line: each run of whitespace that holds a line break, such as a line break
 * with the indentation after it or a blank line, becomes one `⏎`. Other
 * whitespace stays as it is.
 *
 * @param text - Text that may span lines, such as an error message or a path.
 * @returns The text on one line.
 */
export function collapseLineBreaks(text: string): string {
  return text.replaceAll(WHITESPACE_PATTERN, run =>
    LINE_BREAK_PATTERN.test(run) ? LINE_BREAK_MARK : run,
  )
}
