import { describe, expect, it } from 'vitest'

import type { Diagnostic } from '../../types/mutant/diagnostic'

import { compareDiagnostics } from '../../core/compare-diagnostics'

/**
 * Creates a warning of `example.ts` at line 1, column 1.
 *
 * @param overrides - Fields that differ from the default diagnostic.
 * @returns Diagnostic with the given fields.
 */
function createDiagnostic(overrides: Partial<Diagnostic>): Diagnostic {
  return {
    message: 'Something needs attention.',
    code: 'malformed-directive',
    severity: 'warning',
    file: 'example.ts',
    column: 1,
    line: 1,
    ...overrides,
  }
}

describe('compareDiagnostics', () => {
  it.each([
    {
      second: createDiagnostic({ file: 'example.ts' }),
      first: createDiagnostic({ file: null }),
      given: 'problems of the run first',
    },
    {
      second: createDiagnostic({ file: 'b.ts' }),
      first: createDiagnostic({ file: 'a.ts' }),
      given: 'files by name',
    },
    {
      first: createDiagnostic({ column: null, line: null }),
      given: 'problems without a line first',
      second: createDiagnostic({ line: 1 }),
    },
    {
      second: createDiagnostic({ line: 10 }),
      first: createDiagnostic({ line: 2 }),
      given: 'lines as numbers',
    },
    {
      first: createDiagnostic({ column: null }),
      given: 'problems without a column first',
      second: createDiagnostic({ column: 1 }),
    },
    {
      second: createDiagnostic({ column: 12 }),
      first: createDiagnostic({ column: 3 }),
      given: 'columns as numbers',
    },
    {
      first: createDiagnostic({ code: 'malformed-directive' }),
      second: createDiagnostic({ code: 'unknown-mutator' }),
      given: 'codes',
    },
    {
      second: createDiagnostic({ message: 'Second problem.' }),
      first: createDiagnostic({ message: 'First problem.' }),
      given: 'messages',
    },
    {
      first: createDiagnostic({ code: 'malformed-directive', file: null }),
      second: createDiagnostic({ code: 'unknown-mutator', file: null }),
      given: 'codes when neither has a file',
    },
    {
      second: createDiagnostic({
        message: 'Second problem.',
        column: null,
        line: null,
      }),
      first: createDiagnostic({
        message: 'First problem.',
        column: null,
        line: null,
      }),
      given: 'messages when neither has a line',
    },
    {
      first: createDiagnostic({ code: 'malformed-directive', column: null }),
      second: createDiagnostic({ code: 'unknown-mutator', column: null }),
      given: 'codes when neither has a column',
    },
  ])('sorts diagnostics by $given', ({ second, first }) => {
    expect(compareDiagnostics(first, second)).toBeLessThan(0)
    expect(compareDiagnostics(second, first)).toBeGreaterThan(0)
    expect([second, first].toSorted(compareDiagnostics)).toStrictEqual([
      first,
      second,
    ])
  })

  it('finds equal diagnostics equal', () => {
    expect(compareDiagnostics(createDiagnostic({}), createDiagnostic({}))).toBe(
      0,
    )
  })
})
