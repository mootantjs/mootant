import type { MutantCandidate } from '../../types/mutant/mutant-candidate'

import { createMutantId } from './create-mutant-id'

/**
 * Assigns ids to the candidates of one file. A candidate is identified by the
 * change it amounts to: its focus when it has one, such as an attribute that a
 * change of a JSX element removes, a removed element or argument, or the part a
 * plugin mutator names, and otherwise its whole range. So an edit inside the
 * range outside the focus, such as in the children of the element, keeps the
 * id. Candidates with the same scope, mutator, original text and replacement of
 * that change are told apart by how many of them come earlier in canonical
 * order. Every candidate gets an id before the solitary rule and deduplication
 * drop any, so dropped and ignored candidates still count and never change the
 * ids of the others.
 *
 * @param candidates - Candidates of the file without no-ops, in canonical
 *   order.
 * @param file - Display path of the file.
 * @param source - Text of the file the candidate ranges index into.
 * @returns Id of every candidate.
 */
export function assignMutantIds(
  candidates: readonly MutantCandidate[],
  file: string,
  source: string,
): Map<MutantCandidate, string> {
  let occurrences = new Map<string, number>()
  let ids = new Map<MutantCandidate, string>()
  for (let candidate of candidates) {
    let change = candidate.focus ?? candidate
    let original = normalizeLineBreaks(source.slice(change.start, change.end))
    let replacement = normalizeLineBreaks(change.text)
    let scope = candidate.scope ?? ''
    let mutator = candidate.registered.id
    let key = JSON.stringify([scope, mutator, original, replacement])
    let occurrence = occurrences.get(key) ?? 0
    occurrences.set(key, occurrence + 1)
    ids.set(
      candidate,
      createMutantId({
        replacement,
        path: file,
        occurrence,
        original,
        mutator,
        scope,
      }),
    )
  }
  return ids
}

/**
 * Replaces CRLF and CR line breaks with LF, so a checkout with Windows line
 * endings hashes the same texts. A text without a carriage return is returned
 * as it is.
 *
 * @param text - Text that may contain any line breaks.
 * @returns Text with LF line breaks only.
 */
function normalizeLineBreaks(text: string): string {
  return text.includes('\r') ? text.replaceAll(/\r\n?/gu, '\n') : text
}
