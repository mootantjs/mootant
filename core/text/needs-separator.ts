/**
 * Pairs of characters that form a different token when written together: a new
 * `<` before a TypeScript type assertion or a JSX element gives `<<`.
 */
let mergingPairs = new Set(['++', '--', '//', '/*', '<<'])

/**
 * Identifier character at the start of a text, a Unicode escape included. The
 * end of a text is tested on its last character, because V8 fails to match a
 * class with a property escape before `$` against an astral character.
 */
const IDENTIFIER_CHARACTER_PATTERN = /^[\p{ID_Continue}$\\\u{200C}\u{200D}]/u

/**
 * Decimal digit.
 */
const DIGIT_PATTERN = /\d/u

/**
 * Digit or numeric separator of a decimal integer literal.
 */
const INTEGER_CHARACTER_PATTERN = /[\d_]/u

/**
 * Tells whether two texts written next to each other would merge into different
 * tokens, so that a space must separate them: `+` and `-b` give `+-b`, but `-`
 * and `-b` give `--b`.
 *
 * @param before - Text on the left of the junction.
 * @param after - Text on the right of the junction.
 * @returns Whether a space is needed at the junction. False when either text is
 *   empty.
 */
export function needsSeparator(before: string, after: string): boolean {
  if (before === '' || after === '') {
    return false
  }
  return (
    mergingPairs.has(before.slice(-1) + after.slice(0, 1)) ||
    (before.endsWith('<') && after.startsWith('!--')) ||
    (IDENTIFIER_CHARACTER_PATTERN.test(getLastCharacter(before)) &&
      IDENTIFIER_CHARACTER_PATTERN.test(after)) ||
    (after.startsWith('.') && endsWithInteger(before))
  )
}

/**
 * Tells whether a text ends with a decimal integer literal, such as `1` or
 * `1_000`, which a `.` right after it would turn into a fraction. Digits that
 * end a name, such as `a1`, a fraction, such as `1.5`, or a literal with a
 * letter before them, such as `1e5` or `0x10`, take no `.` that way. Dots
 * before the digits read as spreads three at a time, so the digits of `...1`
 * are an integer and those of `....5` a fraction. Digits after the sign of an
 * exponent, such as `1e+5`, count, which only adds a space where none is
 * needed. The digits and dots are read back from the end, so a long text costs
 * no more than a short one.
 *
 * @param text - Text on the left of the junction.
 * @returns Whether the text ends with such a literal.
 */
function endsWithInteger(text: string): boolean {
  let start = text.length
  if (!DIGIT_PATTERN.test(text.charAt(start - 1))) {
    return false
  }
  while (start > 0 && INTEGER_CHARACTER_PATTERN.test(text.charAt(start - 1))) {
    start -= 1
  }
  let dots = 0
  while (text.charAt(start - dots - 1) === '.') {
    dots += 1
  }
  let previous = text.slice(0, start)
  return (
    text.charAt(start) !== '_' &&
    dots % 3 === 0 &&
    (previous === '' ||
      !IDENTIFIER_CHARACTER_PATTERN.test(getLastCharacter(previous)))
  )
}

/**
 * Reads the last character of a text, both halves of a surrogate pair included.
 *
 * @param text - Text that is not empty.
 * @returns The last code point of the text as a string.
 */
function getLastCharacter(text: string): string {
  return [...text.slice(-2)].at(-1)!
}
