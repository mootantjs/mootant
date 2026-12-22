import type { MutantCandidate } from '../../types/mutant/mutant-candidate'

import { isPluginMutator } from '../plugins/is-plugin-mutator'
import { getCanonicalEdit } from './get-canonical-edit'
import { compareTargets } from './compare-targets'

/**
 * Candidates that deduplication keeps and drops.
 */
interface DeduplicationOutcome {
  /**
   * Every dropped candidate, with the kept candidate that produces the same
   * file.
   */
  duplicates: Map<MutantCandidate, MutantCandidate>

  /**
   * The candidates that produce a new mutated file, in canonical order.
   */
  kept: MutantCandidate[]
}

/**
 * Keeps one candidate of every group of candidates that produce the same
 * mutated file: a built-in candidate over a plugin candidate that makes the
 * same change, and otherwise the first in canonical order but by the node each
 * replacement names (see `getTarget`), so the removal of an element competes
 * from the start of its literal, as the whole literal it amounts to does. Two
 * candidates are compared by the smallest edit that turns the original text
 * into their mutated text (see `getCanonicalEdit`), so a nested duplicate, such
 * as dropping either `!` of `!!a`, is found as well as the same replacement
 * from two mutators. The mutated text has the spaces that keep a replacement
 * apart from the code next to it, as the mutant switch does: `List()` in place
 * of `[y]` in `typeof[y]` gives `typeof List()`, not the `typeofList()` of
 * another candidate. Statuses do not matter: the candidate this order keeps
 * wins even when it is ignored.
 *
 * @param candidates - Candidates of one file in canonical order.
 * @param text - Text of the file.
 * @param edits - Smallest edits already read for candidates of the file, which
 *   the edits read here are added to; none when omitted.
 * @returns The candidates that produce a new mutated file, in canonical order,
 *   and the dropped ones with the kept candidate each duplicates.
 */
export function deduplicateCandidates(
  candidates: readonly MutantCandidate[],
  text: string,
  edits = new Map<MutantCandidate, string>(),
): DeduplicationOutcome {
  let seen = new Map<string, MutantCandidate>()
  let duplicates = new Map<MutantCandidate, MutantCandidate>()
  let plugins: MutantCandidate[] = []

  /**
   * Keeps a candidate whose mutated file no candidate kept before gives, and
   * drops it as a duplicate of that candidate otherwise.
   *
   * @param candidate - Next candidate in the order of the groups.
   */
  function keepFirst(candidate: MutantCandidate): void {
    let key = getCanonicalEdit(text, candidate, edits)
    let first = seen.get(key)
    if (first) {
      duplicates.set(candidate, first)
    } else {
      seen.set(key, candidate)
    }
  }

  for (let candidate of candidates.toSorted(compareTargets)) {
    if (isPluginMutator(candidate.registered.id)) {
      plugins.push(candidate)
    } else {
      keepFirst(candidate)
    }
  }
  for (let candidate of plugins) {
    keepFirst(candidate)
  }

  return {
    kept: candidates.filter(candidate => !duplicates.has(candidate)),
    duplicates,
  }
}
