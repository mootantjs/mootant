import type { Mutant } from '../../types/mutant/mutant'

import { separateReplacement } from '../text/separate-replacement'

/**
 * Places of a file where the mutant switch writes a host otherwise.
 */
interface HostPlaces {
  /**
   * Guards by the offsets where statements of a list start
   * (`findStatementStarts`).
   */
  statementStarts: ReadonlyMap<number, string>

  /**
   * Offsets where JSX hosts need braces (`findJsxBraceStarts`).
   */
  jsxBraceStarts: ReadonlySet<number>
}

/**
 * Writes the text of a file with one mutant applied, for the type check, in two
 * forms: `tested` as the mutant switch runs it, the replacement of an
 * `expression` in parentheses, and `shown` as reports show it, in place of the
 * range as it is, with only the spaces that keep it from joining the tokens
 * around it (`separateReplacement`). Both keep what keeps the code the same
 * program: the guard of a statement start, which stops a previous line without
 * a semicolon from taking a parenthesized host as call arguments, braces in
 * place of a quoted JSX attribute value or JSX element child, and braces around
 * the replacement of a `block`, which keep its declarations in its block.
 * TypeScript reads the forms differently only where parentheses change its
 * analysis, such as a condition of `true` in parentheses, which it does not
 * take as always true. The removal of an element or a member is written as is
 * in both.
 *
 * @param source - Text of the file as read.
 * @param mutant - Mutant to apply.
 * @param places - Places of the file where hosts are written otherwise.
 * @returns The text of the file in both forms, the same for all but
 *   `expression`.
 */
export function writeCheckedTexts(
  source: string,
  mutant: Mutant,
  places: HostPlaces,
): { tested: string; shown: string } {
  let tested = mutant.replacement
  let shown = mutant.replacement
  if (mutant.kind === 'block') {
    tested = `{${mutant.replacement}}`
    shown = tested
  } else if (mutant.kind === 'expression') {
    let guard = places.statementStarts.get(mutant.start) ?? ''
    tested = `${guard}(${mutant.replacement})`
    shown = `${guard}${separateReplacement(source, mutant)}`
    if (places.jsxBraceStarts.has(mutant.start)) {
      tested = `{${tested}}`
      shown = `{${shown}}`
    }
  }
  let before = source.slice(0, mutant.start)
  let after = source.slice(mutant.end)
  return {
    tested: `${before}${tested}${after}`,
    shown: `${before}${shown}${after}`,
  }
}
