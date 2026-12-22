import { describe, expect, it } from 'vitest'

import type { MutantCandidate } from '../../../types/mutant/mutant-candidate'

import { getCanonicalEdit } from '../../../core/generate/get-canonical-edit'

/**
 * Builds a candidate that replaces a range with a text.
 *
 * @param start - Start of the replaced range.
 * @param end - End of the replaced range.
 * @param text - Replacement text.
 * @returns Candidate of a test mutator.
 */
function createCandidate(
  start: number,
  end: number,
  text: string,
): MutantCandidate {
  return {
    registered: { id: 'test-mutator' },
    kind: 'expression',
    ignoreRule: null,
    solitary: null,
    emission: 0,
    scope: null,
    start,
    text,
    end,
  } as never
}

/**
 * Reads the smallest edit of a candidate with no edits read before.
 *
 * @param text - Original text.
 * @param candidate - Candidate that replaces a range of the text.
 * @returns Key of the candidate.
 */
function read(text: string, candidate: MutantCandidate): string {
  return getCanonicalEdit(text, candidate, new Map())
}

describe('getCanonicalEdit', () => {
  it('describes a candidate by the smallest edit of the text', () => {
    expect(read('x = 1 + 2', createCandidate(4, 9, '1 - 2'))).toBe('6:7:-')
  })

  it('gives two nested removals of the same file the same key', () => {
    let text = 'x = !!a'

    expect(read(text, createCandidate(4, 7, '!a'))).toBe(
      read(text, createCandidate(5, 7, 'a')),
    )
  })

  it('reads the text after the replaced range when the replacement matches its start', () => {
    let text = 'x = !!!a'

    expect(read(text, createCandidate(4, 6, '!'))).toBe('6:7:')
    expect(read(text, createCandidate(4, 5, ''))).toBe('6:7:')
  })

  it('keeps a text apart from the code before it, as the mutant runs', () => {
    let text = 'x = typeof[y]'

    expect(read(text, createCandidate(10, 13, 'List()'))).toBe('10:13: List()')
  })

  it('takes the key read before for the candidate', () => {
    let candidate = createCandidate(4, 5, '3')

    expect(
      getCanonicalEdit('x = 1', candidate, new Map([[candidate, 'known']])),
    ).toBe('known')
  })

  it('keeps the key it reads for the candidate', () => {
    let candidate = createCandidate(4, 5, '3')
    let edits = new Map<MutantCandidate, string>()
    let key = getCanonicalEdit('x = 1', candidate, edits)

    expect(edits.get(candidate)).toBe(key)
  })
})
