/**
 * The escape character, U+001B, which starts every color code.
 */
const ESCAPE = '\u{1B}'

/**
 * The number and the `m` that end a color code after its `ESC[`.
 */
const COLOR_CODE = /^(?<code>\d+)m/u

/**
 * Makes the color codes of a text visible, so tests can compare colored output
 * as readable text: every code such as `ESC[90m` becomes `<90>`.
 *
 * @param text - Text with color codes.
 * @returns The same text with the codes spelled out.
 */
export function showEscapes(text: string): string {
  let [first = '', ...rest] = text.split(`${ESCAPE}[`)
  return [
    first,
    ...rest.map(part => part.replace(COLOR_CODE, '<$<code>>')),
  ].join('')
}
