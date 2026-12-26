import type { MutantHost } from '../../types/mutant/mutant-host'

import { pickFocus } from './pick-focus'

/**
 * Copies how a candidate or a mutant is hosted: its kind with its focus and,
 * for the removal of an element or a member, its literal, or the wider range
 * that any other mutant is hosted around. An entry without a focus or such a
 * range gets no key for it.
 *
 * @param entry - Candidate or mutant.
 * @returns Its kind, focus and literal or wider range.
 */
export function pickHost(entry: MutantHost): MutantHost {
  if ('list' in entry) {
    let { focus, kind, list } = entry
    return { focus, kind, list }
  }
  return {
    kind: entry.kind,
    ...(entry.host && { host: entry.host }),
    ...pickFocus(entry),
  }
}
