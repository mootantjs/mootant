import { describe, expect, it } from 'vitest'

import type { SkippedMutant } from '../../../types/mutant/skipped-mutant'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { createListingResult } from '../../../core/testing/create-listing-result'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Snippet of the tests: an array literal and a call with a string.
 */
const CODE = "let list = [a, b]\nf('x')\n"

/**
 * Removal of the first element, with its comma, and an ignored change of the
 * string.
 */
const MUTANTS = [
  createMutant({
    focus: { start: 12, text: '', end: 13 },
    mutator: 'array-element',
    replacement: '',
    start: 12,
    end: 15,
  }),
  createMutant({
    mutator: 'string-literal',
    status: 'Ignored',
    replacement: "''",
    reason: 'fixed',
    start: 20,
    id: 'm2',
    end: 23,
  }),
]

/**
 * Candidates that a rule skipped, one justified by the removal and one with a
 * focus.
 */
const SKIPPED: SkippedMutant[] = [
  {
    reason:
      'a finer array-element mutant lies inside the code it removes, and killing that mutant needs a test that observes this code',
    by: { mutator: 'array-element', start: 12, id: 'm1' },
    mutator: 'statement-removal',
    category: 'subsumed',
    file: 'example.ts',
    replacement: ';',
    rule: 'solitary',
    heuristic: true,
    kind: 'block',
    start: 0,
    end: 17,
  },
  {
    reason: 'it produces the same mutated file as an earlier mutant',
    focus: { start: 15, text: '', end: 16 },
    mutator: 'array-element',
    category: 'duplicate',
    file: 'example.ts',
    rule: 'duplicate',
    heuristic: false,
    kind: 'element',
    replacement: '',
    start: 13,
    by: null,
    end: 16,
  },
]

/**
 * Warnings of the snippet, the later one first.
 */
const DIAGNOSTICS: Diagnostic[] = [
  {
    // spell-checker: disable-next-line
    message: 'Unknown mutator "strng-literal" in mootant-ignore-next-line.',
    code: 'unknown-mutator',
    severity: 'warning',
    file: 'example.ts',
    column: 1,
    line: 2,
  },
  {
    // spell-checker: disable-next-line
    message: 'Unrecognized ignore directive "mootant-ignore-nextline".',
    code: 'malformed-directive',
    severity: 'warning',
    file: 'example.ts',
    column: 1,
    line: 1,
  },
]

describe('createListingResult', () => {
  it('lists mutants with positions, texts and the mutated snippet', () => {
    expect(
      createListingResult(
        { diagnostics: DIAGNOSTICS, skipped: SKIPPED, mutants: MUTANTS },
        { skipped: true, code: CODE },
      ),
    ).toStrictEqual({
      skipped: [
        {
          reason:
            'a finer array-element mutant lies inside the code it removes, and killing that mutant needs a test that observes this code',
          by: { mutator: 'array-element', column: 13, id: 'm1', line: 1 },
          original: 'let list = [a, b]',
          mutator: 'statement-removal',
          category: 'subsumed',
          replacement: ';',
          rule: 'solitary',
          heuristic: true,
          column: 1,
          line: 1,
        },
        {
          reason: 'it produces the same mutated file as an earlier mutant',
          focus: { replacement: '', original: 'b', column: 16, line: 1 },
          mutator: 'array-element',
          category: 'duplicate',
          rule: 'duplicate',
          heuristic: false,
          replacement: '',
          original: ', b',
          column: 14,
          by: null,
          line: 1,
        },
      ],
      diagnostics: [
        {
          // spell-checker: disable-next-line
          message: 'Unrecognized ignore directive "mootant-ignore-nextline".',
          code: 'malformed-directive',
          severity: 'warning',
          column: 1,
          line: 1,
        },
        {
          message:
            // spell-checker: disable-next-line
            'Unknown mutator "strng-literal" in mootant-ignore-next-line.',
          code: 'unknown-mutator',
          severity: 'warning',
          column: 1,
          line: 2,
        },
      ],
      mutants: [
        {
          focus: { replacement: '', original: 'a', column: 13, line: 1 },
          code: "let list = [b]\nf('x')\n",
          mutator: 'array-element',
          original: 'a, ',
          replacement: '',
          column: 13,
          id: 'm1',
          line: 1,
        },
      ],
      ignored: [
        {
          code: "let list = [a, b]\nf('')\n",
          mutator: 'string-literal',
          replacement: "''",
          original: "'x'",
          reason: 'fixed',
          column: 3,
          id: 'm2',
          line: 2,
        },
      ],
    })
  })

  it('keeps a replacement apart from the code next to it in the mutated snippet', () => {
    let code = 'x = typeof[y]\nreturn!flag\n'
    let mutants = [
      createMutant({
        replacement: 'typeofList()',
        mutator: 'acme/call',
        start: 4,
        end: 13,
      }),
      createMutant({
        replacement: 'List()',
        mutator: 'acme/list',
        start: 10,
        id: 'm2',
        end: 13,
      }),
      createMutant({
        mutator: 'acme/flag',
        replacement: 'true',
        start: 20,
        id: 'm3',
        end: 25,
      }),
    ]

    expect(
      createListingResult(
        { diagnostics: [], skipped: [], mutants },
        { skipped: false, code },
      ).mutants.map(mutant => mutant.code),
    ).toStrictEqual([
      'x = typeofList()\nreturn!flag\n',
      'x = typeof List()\nreturn!flag\n',
      'x = typeof[y]\nreturn true\n',
    ])
  })

  it('leaves the skipped candidates out unless they were listed', () => {
    expect(
      createListingResult(
        { skipped: SKIPPED, diagnostics: [], mutants: [] },
        { skipped: false, code: CODE },
      ),
    ).toStrictEqual({ diagnostics: [], mutants: [], ignored: [] })
    expect(
      createListingResult(
        { diagnostics: [], skipped: [], mutants: [] },
        { skipped: true, code: CODE },
      ),
    ).toStrictEqual({ diagnostics: [], mutants: [], ignored: [], skipped: [] })
  })
})
