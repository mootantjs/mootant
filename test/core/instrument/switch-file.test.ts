import { describe, expect, it } from 'vitest'
import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import { switchFile } from '../../../core/instrument/switch-file'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Compilers of a project without Svelte and Vue.
 */
const NO_COMPILERS = { svelte: null, vue: null }

/**
 * Svelte component whose bound value the mutants replace.
 */
const BOUND = '<script>let a = $state(1)</script><input bind:value={a} />'

/**
 * Vue component with an event handler and an interpolation.
 */
const HANDLED = '<template><p @click="go(); n++">{{ a }}</p></template>'

describe('switchFile', () => {
  it('returns the switched text of a file', () => {
    let source = 'if (!process.env.CI) return\nmodule.exports = 1\n'

    expect(
      switchFile(
        {
          mutants: [createMutant({ file: 'a.js', start: 45, end: 46 })],
          file: 'a.js',
          source,
        },
        NO_COMPILERS,
      ),
    ).toBe(
      'if (!process.env.CI) return\nmodule.exports = (globalThis.__mootant?.hit("m1") ? (x) : (1))\n',
    )
  })

  it('does not compile components without their compiler', () => {
    expect(
      switchFile(
        {
          mutants: [createMutant({ file: 'a.svelte', start: 53, end: 54 })],
          file: 'a.svelte',
          source: BOUND,
        },
        NO_COMPILERS,
      ),
    ).toBe(
      '<script>let a = $state(1)</script><input bind:value={(globalThis.__mootant?.hit("m1") ? (x) : (a))} />',
    )
  })

  it('compiles the switched template of a Vue component', () => {
    expect(
      switchFile(
        {
          mutants: [
            createMutant({
              replacement: 'n--',
              file: 'a.vue',
              start: 27,
              end: 30,
            }),
          ],
          source: HANDLED,
          file: 'a.vue',
        },
        { svelte: null, vue },
      ),
    ).toBe(
      '<template><p @click="go(); {}(Math[Symbol.for(`mootant`)]?.hit(`m1`) ? (n--) : (n++))">{{ a }}</p></template>',
    )
  })

  it.each([
    {
      mutants: [
        createMutant({ start: 0, end: 5 }),
        createMutant({ start: 3, id: 'm2', end: 7 }),
      ],
      message: 'Mutant ranges of example.ts overlap at 3.',
      name: 'that cannot be built',
      source: 'let a = 1',
      file: 'a.ts',
    },
    {
      mutants: [
        createMutant({
          replacement: 'if (a {',
          kind: 'block',
          file: 'a.js',
          start: 25,
          end: 35,
        }),
      ],
      message: 'The switched file does not parse: Expected `)` but found `{`',
      source: 'export function f(a) {\n  if (a) a()\n}\n',
      name: 'that does not parse',
      file: 'a.js',
    },
    {
      mutants: [
        createMutant({
          replacement: 'break',
          kind: 'block',
          file: 'a.js',
          start: 25,
          end: 28,
        }),
      ],
      name: 'with a jump without a target, which only the whole file shows',
      message: 'The switched file does not parse: Illegal break statement',
      source: 'export function f(a) {\n  a()\n}\n',
      file: 'a.js',
    },
    {
      message:
        'Svelte does not compile the switched file: Can only bind to an Identifier or MemberExpression or a `{get, set}` pair https://svelte.dev/e/bind_invalid_expression',
      mutants: [createMutant({ file: 'a.svelte', start: 53, end: 54 })],
      name: 'that Svelte does not compile',
      file: 'a.svelte',
      source: BOUND,
    },
    {
      mutants: [
        createMutant({
          replacement: 'a +',
          file: 'a.vue',
          start: 35,
          end: 36,
        }),
      ],
      message:
        'Vue does not compile the switched template: Error parsing JavaScript expression: Unexpected token (1:47)',
      name: 'whose template Vue does not compile',
      source: HANDLED,
      file: 'a.vue',
    },
  ])(
    'throws for a switched text $name',
    ({ message, mutants, source, file }) => {
      expect(() =>
        switchFile({ mutants, source, file }, { svelte, vue }),
      ).toThrow(message)
    },
  )
})
