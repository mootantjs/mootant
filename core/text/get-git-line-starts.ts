/**
 * Lists the offsets at which the lines of a text start as git counts them,
 * after line feeds only: unlike `getLineStarts`, a lone carriage return, U+2028
 * and U+2029 do not end a line.
 *
 * @param text - Text as read from disk.
 * @returns Start offset of every line in order. The first entry skips a leading
 *   byte order mark, as `getLineStarts` does.
 */
export function getGitLineStarts(text: string): number[] {
  let starts = [text.codePointAt(0) === 0xfe_ff ? 1 : 0]
  for (
    let index = text.indexOf('\n');
    index !== -1;
    index = text.indexOf('\n', index + 1)
  ) {
    starts.push(index + 1)
  }
  return starts
}
