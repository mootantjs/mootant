import { describe, expect, it } from 'vitest'

import type { RegisteredMutator } from '../../../types/mutator/registered-mutator'
import type { MutantCandidate } from '../../../types/mutant/mutant-candidate'
import type { IgnoreRule } from '../../../types/mutant/ignore-rule'

import { deduplicateCandidates } from '../../../core/generate/deduplicate-candidates'
import { compareCandidates } from '../../../core/generate/compare-candidates'
import { separateReplacement } from '../../../core/text/separate-replacement'

/**
 * Mutator that every candidate of these tests belongs to.
 */
const REGISTERED: RegisteredMutator = {
  mutator: { meta: { description: 'Test.' }, create: () => ({}) },
  id: 'test-mutator',
  rank: 0,
}

/**
 * Rule that marks a candidate as ignored.
 */
const IGNORE_RULE: IgnoreRule = {
  source: { directive: 'mootant-ignore-file', column: 1, line: 1 },
  reason: 'generated',
  mutators: null,
  kind: 'file',
  line: null,
  order: 0,
  start: 0,
  end: 0,
}

/**
 * Keeps the candidates whose whole mutated text, with the spaces that keep each
 * replacement apart from the code next to it, no earlier candidate gives.
 *
 * @param candidates - Candidates in order.
 * @param text - Text the candidates replace in.
 * @returns The first candidate of each mutated text.
 */
function keepFirstMutatedTexts(
  candidates: MutantCandidate[],
  text: string,
): MutantCandidate[] {
  let seen = new Set<string>()
  return candidates.filter(candidate => {
    let mutated =
      text.slice(0, candidate.start) +
      separateReplacement(text, {
        replacement: candidate.text,
        start: candidate.start,
        end: candidate.end,
      }) +
      text.slice(candidate.end)
    let isNew = !seen.has(mutated)
    seen.add(mutated)
    return isNew
  })
}

/**
 * Builds a candidate for every range of a text and every replacement, ordered
 * by start, then end, then replacement.
 *
 * @param text - Text whose ranges the candidates replace.
 * @param replacements - Replacement texts of each range.
 * @returns Candidates of the test mutator.
 */
function createAllCandidates(
  text: string,
  replacements: string[],
): MutantCandidate[] {
  let offsets = Array.from({ length: text.length + 1 }, (_, offset) => offset)
  return offsets.flatMap(start =>
    offsets
      .slice(start)
      .flatMap(end =>
        replacements.map(replacement =>
          createCandidate(start, end, replacement),
        ),
      ),
  )
}

/**
 * Builds a candidate that replaces a range with a text.
 *
 * @param start - Start of the replaced range.
 * @param end - End of the replaced range.
 * @param text - Replacement text.
 * @returns Candidate of the test mutator.
 */
function createCandidate(
  start: number,
  end: number,
  text: string,
): MutantCandidate {
  return {
    registered: REGISTERED,
    kind: 'expression',
    ignoreRule: null,
    solitary: null,
    emission: 0,
    scope: null,
    start,
    text,
    end,
  }
}

describe('deduplicateCandidates', () => {
  it('drops the inner of two nested removals that give the same file', () => {
    let outer = createCandidate(4, 7, '!a')
    let inner = createCandidate(5, 7, 'a')

    expect(deduplicateCandidates([outer, inner], 'x = !!a').kept).toStrictEqual(
      [outer],
    )
  })

  it('keeps one removal of identical array elements', () => {
    let text = 'x = [b, b, c]'
    let first = createCandidate(4, 13, '[b, c]')
    let second = createCandidate(4, 13, '[b, c]')
    let third = createCandidate(4, 13, '[b, b]')

    expect(
      deduplicateCandidates([first, second, third], text).kept,
    ).toStrictEqual([first, third])
  })

  it('keeps the first candidate also when it is ignored', () => {
    let ignored = { ...createCandidate(4, 5, '2'), ignoreRule: IGNORE_RULE }
    let pending = createCandidate(4, 5, '2')

    expect(
      deduplicateCandidates([ignored, pending], 'x = 1').kept,
    ).toStrictEqual([ignored])
  })

  it('keeps a text that the mutant switch keeps apart from the code before it', () => {
    let text = 'x = typeof[y]'
    let call = createCandidate(4, 13, 'typeofList()')
    let operand = createCandidate(10, 13, 'List()')

    expect(deduplicateCandidates([call, operand], text).kept).toStrictEqual([
      call,
      operand,
    ])
  })

  it('drops a text that gives the same file once kept apart from the code next to it', () => {
    let text = 'return!flag'
    let spaced = createCandidate(6, 11, ' true')
    let bare = createCandidate(6, 11, 'true')

    expect(deduplicateCandidates([spaced, bare], text).kept).toStrictEqual([
      spaced,
    ])
  })

  it('drops a name that ends with a digit before a member as the same file', () => {
    let text = 'x = s1.trim().trim()'
    let outer = createCandidate(4, 20, 's1.trim()')
    let inner = createCandidate(4, 13, 's1')

    expect(deduplicateCandidates([outer, inner], text).kept).toStrictEqual([
      outer,
    ])
  })

  it('keeps texts that differ only in whitespace', () => {
    let spaced = createCandidate(4, 9, 'a  b')
    let single = createCandidate(4, 9, 'a b')

    expect(
      deduplicateCandidates([spaced, single], 'x = a + b').kept,
    ).toHaveLength(2)
  })

  it('finds the same duplicates as comparing whole mutated texts', () => {
    let text = 'aab(ab)ba'
    let candidates = createAllCandidates(text, [
      '',
      'a',
      'b',
      'ab',
      'ba',
      'aab',
      '(a)',
      'abab',
    ]).toSorted(compareCandidates)

    expect(deduplicateCandidates(candidates, text).kept).toStrictEqual(
      keepFirstMutatedTexts(candidates, text),
    )
  })

  it('keeps the candidate whose target comes first in canonical order', () => {
    let removal: MutantCandidate = {
      ...createCandidate(5, 6, ''),
      focus: { text: '', start: 5, end: 6 },
      list: { start: 4, end: 7 },
      kind: 'element',
    }
    let literal = {
      ...createCandidate(4, 7, '[]'),
      registered: { ...REGISTERED, rank: 1 },
    }

    expect(deduplicateCandidates([literal, removal], 'x = [y]')).toStrictEqual({
      duplicates: new Map([[literal, removal]]),
      kept: [removal],
    })
  })

  it('names the kept candidate that each dropped candidate duplicates', () => {
    let text = 'x = [b, b, c]'
    let first = createCandidate(4, 13, '[b, c]')
    let second = createCandidate(4, 13, '[b, c]')
    let third = createCandidate(4, 13, '[b, c]')

    expect(
      deduplicateCandidates([first, second, third], text).duplicates,
    ).toStrictEqual(
      new Map([
        [second, first],
        [third, first],
      ]),
    )
  })

  it('prefers a built-in replacement even when the plugin uses its parent', () => {
    let builtin = createCandidate(4, 10, 'a')
    let same = { ...builtin, emission: 1 }
    let host = {
      ...createCandidate(0, 10, 'x = a'),
      registered: { ...REGISTERED, id: 'acme/test' },
    }
    let different = { ...host, text: 'x = b' }
    let copy = { ...different, emission: 1 }

    expect(
      deduplicateCandidates(
        [host, different, copy, builtin, same],
        'x = a && b',
      ),
    ).toStrictEqual({
      duplicates: new Map([
        [copy, different],
        [same, builtin],
        [host, builtin],
      ]),
      kept: [different, builtin],
    })
  })

  it('reads every smallest edit once with the edits read before', () => {
    let text = 'x = 1 + 2'
    let first = createCandidate(4, 5, '3')
    let second = createCandidate(8, 9, '4')
    let edits = new Map([
      [second, 'same'],
      [first, 'same'],
    ])

    expect(
      deduplicateCandidates([first, second], text, edits).kept,
    ).toStrictEqual([first])
  })

  it('adds the smallest edits it reads to the given ones', () => {
    let candidate = createCandidate(4, 5, '3')
    let edits = new Map<MutantCandidate, string>()
    deduplicateCandidates([candidate], 'x = 1', edits)

    expect(edits).toStrictEqual(new Map([[candidate, '4:5:3']]))
  })
})
