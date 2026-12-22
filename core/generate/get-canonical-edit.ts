import type { MutantCandidate } from '../../types/mutant/mutant-candidate'

import { separateReplacement } from '../text/separate-replacement'

/**
 * Describes the mutated file of a candidate by its smallest edit of the
 * original text, without building the mutated text: the length of the shared
 * prefix, the offset where the shared suffix starts, and the text in between.
 * The prefix is extended forward from the start of the replaced range and the
 * suffix backward from its end, so both stay at or after the start. The mutated
 * text has the spaces that keep a replacement apart from the code next to it,
 * as the mutant switch does (see `separateReplacement`). A key read before is
 * taken from the given edits, and a new one is added to them, so every
 * candidate of a file is read once however many steps compare it.
 *
 * @param text - Original text of the file.
 * @param candidate - Candidate that replaces a range of the text.
 * @param edits - Keys already read for candidates of the same text.
 * @returns Key that is equal for two candidates exactly when they produce the
 *   same file.
 */
export function getCanonicalEdit(
  text: string,
  candidate: MutantCandidate,
  edits: Map<MutantCandidate, string>,
): string {
  let known = edits.get(candidate)
  if (known !== undefined) {
    return known
  }
  let { start, end } = candidate
  let replacement = separateReplacement(text, {
    replacement: candidate.text,
    start,
    end,
  })
  let mutatedLength = text.length - (end - start) + replacement.length
  let limit = Math.min(text.length, mutatedLength)

  /**
   * Reads a code unit of the mutated text at or after the start of the replaced
   * range, where the mutated text is the replacement followed by the original
   * text after the range.
   *
   * @param offset - Offset into the mutated text, not before `start`.
   * @returns The code unit at the offset.
   */
  function readMutated(offset: number): string {
    let index = offset - start
    if (index < replacement.length) {
      return replacement[index]!
    }
    return text[end + index - replacement.length]!
  }

  let prefix = start
  while (prefix < limit && readMutated(prefix) === text[prefix]) {
    prefix++
  }
  let suffix = Math.min(text.length - end, limit - prefix)
  while (
    prefix + suffix < limit &&
    readMutated(mutatedLength - 1 - suffix) === text[text.length - 1 - suffix]
  ) {
    suffix++
  }

  let middle = ''
  for (let offset = prefix; offset < mutatedLength - suffix; offset++) {
    middle += readMutated(offset)
  }
  let key = `${prefix}:${text.length - suffix}:${middle}`
  edits.set(candidate, key)
  return key
}
