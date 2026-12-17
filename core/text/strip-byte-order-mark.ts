/**
 * Removes the byte order mark some editors put at the start of a file, as Node,
 * npm and lilconfig do before they parse JSON.
 *
 * @param text - Text of the file.
 * @returns The text without a leading byte order mark.
 */
export function stripByteOrderMark(text: string): string {
  return text.codePointAt(0) === 0xfe_ff ? text.slice(1) : text
}
