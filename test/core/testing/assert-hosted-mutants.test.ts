import { describe, expect, it } from 'vitest'
import * as svelte from 'svelte/compiler'

import { assertHostedMutants } from '../../../core/testing/assert-hosted-mutants'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Compilers of a project without Svelte and Vue.
 */
const NO_COMPILERS = { svelte: null, vue: null }

describe('assertHostedMutants', () => {
  it('accepts mutants that can be hosted together', () => {
    let mutants = [
      createMutant({ file: 'a.ts', start: 2, end: 3 }),
      createMutant({ file: 'a.ts', start: 5, id: 'm2', end: 6 }),
    ]

    expect(() =>
      assertHostedMutants(
        { source: 'f(a, 1)', file: 'a.ts', mutants },
        NO_COMPILERS,
      ),
    ).not.toThrow()
  })

  it('leaves ignored mutants out', () => {
    let mutants = [
      createMutant({ status: 'Ignored', file: 'a.ts', start: 0, end: 5 }),
      createMutant({
        status: 'Ignored',
        file: 'a.ts',
        start: 3,
        id: 'm2',
        end: 7,
      }),
      createMutant({ file: 'a.ts', start: 8, id: 'm3', end: 9 }),
    ]

    expect(() =>
      assertHostedMutants(
        { source: 'let a = 1', file: 'a.ts', mutants },
        NO_COMPILERS,
      ),
    ).not.toThrow()
  })

  it('names every mutant that cannot be hosted alone, and only those', () => {
    let jump = {
      mutator: 'acme/jump',
      replacement: 'break',
      kind: 'block',
      file: 'a.js',
    } as const
    let mutants = [
      createMutant({ ...jump, start: 18, end: 21 }),
      createMutant({ ...jump, start: 24, id: 'm2', end: 27 }),
      createMutant({ file: 'a.js', start: 30, id: 'm3', end: 31 }),
    ]
    let problem =
      'acme/jump replaces "a()" with "break". The switched file does not parse: Illegal break statement'

    expect(() =>
      assertHostedMutants(
        {
          source: 'function f(a) {\n  a()\n  a()\n  a()\n}\n',
          file: 'a.js',
          mutants,
        },
        NO_COMPILERS,
      ),
    ).toThrow(
      new Error(
        `Cannot host the mutants of a.js:\n2:3: ${problem}\n3:3: ${problem}`,
      ),
    )
  })

  it('reports the problem of the file when each mutant can be hosted alone', () => {
    let mutants = [
      createMutant({ file: 'a.ts', start: 2, end: 7 }),
      createMutant({ file: 'a.ts', start: 6, id: 'm2', end: 11 }),
    ]

    expect(() =>
      assertHostedMutants(
        { source: 'f(a + b + c)', file: 'a.ts', mutants },
        NO_COMPILERS,
      ),
    ).toThrow(
      'Cannot host the mutants of a.ts:\nMutant ranges of a.ts overlap at 6.',
    )
  })

  it('compiles the switched file of a component with its compiler', () => {
    let source = '<script>let a = $state(1)</script><input bind:value={a} />'
    let mutants = [createMutant({ file: 'a.svelte', start: 53, end: 54 })]

    expect(() =>
      assertHostedMutants({ file: 'a.svelte', mutants, source }, NO_COMPILERS),
    ).not.toThrow()
    expect(() =>
      assertHostedMutants(
        { file: 'a.svelte', mutants, source },
        { vue: null, svelte },
      ),
    ).toThrow(
      'Cannot host the mutants of a.svelte:\n1:54: arithmetic-operator replaces "a" with "x". Svelte does not compile the switched file: Can only bind to an Identifier or MemberExpression or a `{get, set}` pair https://svelte.dev/e/bind_invalid_expression',
    )
  })
})
