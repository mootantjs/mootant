import { KEPT } from '../shared/kept'

/**
 * What Bun splits words at.
 */
const SPACE = /[\t\n\f\r ]/u

/**
 * Splits the value of `BUN_OPTIONS` into words by the rule of Bun, which is not
 * that of a shell. A word that starts with `--` goes on to the next space, or
 * to the closing quote when a quote follows its `=` or the spaces after it, and
 * keeps its quotes. Any other word loses its quotes and its backslashes, each
 * of which keeps the next character, inside quotes too.
 *
 * @param text - Value of `BUN_OPTIONS`.
 * @returns The words, which Bun puts before those of its command line, with
 *   each `$` marked (`KEPT`), as no shell reads them.
 */
export function splitBunOptions(text: string): string[] {
  let words: string[] = []
  let index = 0
  /**
   * Passes the characters that a test holds for.
   *
   * @param start - Place to start at.
   * @param holds - Test of one character.
   * @returns Place of the first character it does not hold for, or the end.
   */
  function pass(start: number, holds: (character: string) => boolean): number {
    let place = start
    while (place < text.length && holds(text[place]!)) {
      place += 1
    }
    return place
  }
  for (;;) {
    index = pass(index, character => SPACE.test(character))
    if (index >= text.length) {
      return words
    }
    if (text.startsWith('--', index)) {
      let end = pass(
        index,
        character => character !== '=' && !SPACE.test(character),
      )
      let assigned = text[end] === '='
      let value =
        assigned ? end + 1 : pass(end, character => SPACE.test(character))
      let quote = text[value]
      if (quote === '"' || quote === "'") {
        end = Math.min(
          pass(value + 1, character => character !== quote) + 1,
          text.length,
        )
      } else if (assigned) {
        end = pass(value, character => !SPACE.test(character))
      }
      words.push(markVariables(text.slice(index, end)))
      index = end
      continue
    }
    let word = ''
    let open: string | null = null
    while (index < text.length) {
      let character = text[index]!
      if (character === '\\') {
        index += 1
        word += text[index] ?? ''
      } else if (open === null && SPACE.test(character)) {
        break
      } else if (open === null && (character === '"' || character === "'")) {
        open = character
      } else if (character === open) {
        open = null
      } else {
        word += character
      }
      index += 1
    }
    words.push(markVariables(word))
  }
}

/**
 * Marks each `$` of a word as a plain character.
 *
 * @param word - Word as Bun gets it.
 * @returns The word with the marks.
 */
function markVariables(word: string): string {
  return word.replaceAll('$', `${KEPT}$`)
}
