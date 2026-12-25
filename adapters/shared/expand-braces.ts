/**
 * A pair of braces with a list between them, whose members hold no other list
 * but may hold a range, such as `{1..3}`, unless `KEPT` comes before the first
 * one or a `$` that starts a variable there.
 */
const BRACES =
  /^(?<before>.*?)(?<!\0|(?<!\0)\$)\{(?<list>(?:[^,{}]|\{[^,{}]*\})*(?:,(?:[^,{}]|\{[^,{}]*\})*)+)\}(?<after>.*)$/u

/**
 * Expands the lists in braces of a word or a glob pattern. Of nested lists a
 * word may come more than once.
 *
 * @param word - Word or pattern.
 * @returns A word for each member of its lists, or the word alone without one.
 */
export function expandBraces(word: string): string[] {
  let { before, after, list } = BRACES.exec(word)?.groups ?? {}
  return list === undefined ?
      [word]
    : list
        .split(',')
        .flatMap(member => expandBraces(`${before!}${member}${after!}`))
}
