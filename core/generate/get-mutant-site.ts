import type { SourceRange } from '../../types/source/source-range'

/**
 * Tells where a mutant, a candidate or a skipped candidate is placed: at the
 * start of its focus when it has one, which is where reports show it, and at
 * the start of its range otherwise. The removal of an array element, an object
 * member or an argument has the removed node as its focus, since its range may
 * start at the comma before it or at its call. Ignore directives cover it
 * there, `isActive` answers for it there, and a duplicate or solitary skip that
 * it justifies names it there.
 *
 * @param entry - Mutant, candidate or skipped candidate.
 * @param entry.focus - Edit inside its range that reports show, if any.
 * @param entry.start - Offset of its first replaced character.
 * @returns Offset where it is placed.
 */
export function getMutantSite(entry: {
  focus?: SourceRange
  start: number
}): number {
  return entry.focus?.start ?? entry.start
}
