import { describe, expect, it } from 'vitest'
import * as svelte from 'svelte/compiler'

import { createSwitchedFiles } from '../../../core/instrument/create-switched-files'
import { createMutant } from '../../helpers/create-mutant'

describe('createSwitchedFiles', () => {
  it('switches files with pending mutants and hosts only those', () => {
    expect(
      createSwitchedFiles([
        {
          mutants: [
            createMutant({ replacement: '2', start: 8, end: 9 }),
            createMutant({
              status: 'Ignored',
              start: 12,
              id: 'm2',
              end: 13,
            }),
          ],
          source: 'let a = 1 + 3',
          absolute: '/root/a.ts',
          file: 'a.ts',
        },
      ]),
    ).toStrictEqual({
      switched: [
        {
          switched: 'let a = (globalThis.__mootant?.hit("m1") ? (2) : (1)) + 3',
          original: 'let a = 1 + 3',
          file: '/root/a.ts',
        },
      ],
      diagnostics: [],
    })
  })

  it('leaves out unread files and files without pending mutants', () => {
    expect(
      createSwitchedFiles([
        {
          mutants: [createMutant({ start: 0, end: 1 })],
          absolute: '/root/a.ts',
          source: null,
          file: 'a.ts',
        },
        {
          mutants: [createMutant({ status: 'Ignored', start: 0, end: 1 })],
          absolute: '/root/b.ts',
          file: 'b.ts',
          source: 'a',
        },
        { absolute: '/root/c.ts', file: 'c.ts', source: 'a', mutants: [] },
      ]),
    ).toStrictEqual({ diagnostics: [], switched: [] })
  })

  it('reports a file whose mutants cannot be hosted and goes on', () => {
    expect(
      createSwitchedFiles([
        {
          mutants: [
            createMutant({ start: 0, end: 5 }),
            createMutant({ start: 3, id: 'm2', end: 7 }),
          ],
          absolute: '/root/a.ts',
          source: 'let a = 1',
          file: 'a.ts',
        },
        {
          mutants: [createMutant({ start: 0, end: 1 })],
          absolute: '/root/b.ts',
          file: 'b.ts',
          source: 'a',
        },
      ]),
    ).toStrictEqual({
      diagnostics: [
        {
          message:
            'Cannot host the mutants of a.ts. Mutant ranges of example.ts overlap at 3.',
          code: 'instrument-error',
          severity: 'error',
          column: null,
          file: 'a.ts',
          line: null,
        },
      ],
      switched: [
        {
          switched: ';(globalThis.__mootant?.hit("m1") ? (x) : (a))',
          file: '/root/b.ts',
          original: 'a',
        },
      ],
    })
  })
  it('reports a file whose switched text does not parse and serves the others', () => {
    let math = 'export function add(a, b) {\n  return a + b\n}\n'
    let other = "export function greet(name) {\n  return 'Hello, ' + name\n}\n"

    expect(
      createSwitchedFiles([
        {
          mutants: [
            createMutant({
              file: 'src/math.js',
              replacement: 'a +',
              start: 37,
              end: 42,
            }),
          ],
          absolute: '/p/src/math.js',
          file: 'src/math.js',
          source: math,
        },
        {
          mutants: [
            createMutant({
              replacement: "'Hello, '",
              file: 'src/other.js',
              start: 39,
              id: 'm2',
              end: 55,
            }),
          ],
          absolute: '/p/src/other.js',
          file: 'src/other.js',
          source: other,
        },
      ]),
    ).toStrictEqual({
      diagnostics: [
        {
          message:
            'Cannot host the mutants of src/math.js. The switched file does not parse: Unexpected token',
          code: 'instrument-error',
          file: 'src/math.js',
          severity: 'error',
          column: null,
          line: null,
        },
      ],
      switched: [
        {
          switched:
            "export function greet(name) {\n  return (globalThis.__mootant?.hit(\"m2\") ? ('Hello, ') : ('Hello, ' + name))\n}\n",
          file: '/p/src/other.js',
          original: other,
        },
      ],
    })
  })

  it('reports a Svelte component whose switched text does not compile', () => {
    let source = '<script>let a = $state(1)</script><input bind:value={a} />'

    expect(
      createSwitchedFiles(
        [
          {
            mutants: [createMutant({ file: 'a.svelte', start: 53, end: 54 })],
            absolute: '/root/a.svelte',
            file: 'a.svelte',
            source,
          },
          {
            mutants: [createMutant({ file: 'b.svelte', start: 4, end: 5 })],
            absolute: '/root/b.svelte',
            source: '<p>{b}</p>',
            file: 'b.svelte',
          },
        ],
        { vue: null, svelte },
      ),
    ).toStrictEqual({
      diagnostics: [
        {
          message:
            'Cannot host the mutants of a.svelte. Svelte does not compile the switched file: Can only bind to an Identifier or MemberExpression or a `{get, set}` pair https://svelte.dev/e/bind_invalid_expression',
          code: 'instrument-error',
          severity: 'error',
          file: 'a.svelte',
          column: null,
          line: null,
        },
      ],
      switched: [
        {
          switched: '<p>{(globalThis.__mootant?.hit("m1") ? (x) : (b))}</p>',
          original: '<p>{b}</p>',
          file: '/root/b.svelte',
        },
      ],
    })
  })
})
