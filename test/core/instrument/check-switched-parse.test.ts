import { describe, expect, it } from 'vitest'

import { checkSwitchedParse } from '../../../core/instrument/check-switched-parse'

/**
 * Text of a Vue component whose `<script>` block does not parse, with a script
 * setup block that does.
 */
const BROKEN_VUE =
  '<script>\nexport default {\n</script>\n<script setup>\nfunction f(b) {\n  return 1\n}\n</script>\n'

/**
 * Checks a switched text against an original text that parses.
 *
 * @param file - Path of the file.
 * @param switched - Switched text of the file.
 * @param original - Text of the file as read; `let a = 1` when omitted.
 * @returns Message of the first new error, or null.
 */
function check(
  file: string,
  switched: string,
  original = 'let a = 1',
): string | null {
  return checkSwitchedParse({ original, switched, file })
}

describe('checkSwitchedParse', () => {
  it('accepts a switched file that parses', () => {
    expect(
      check(
        'a.ts',
        'let a = (globalThis.__mootant?.hit("m1") ? (2) : (1)) + 3',
      ),
    ).toBeNull()
  })

  it('gives the message of the parser for a text that does not parse', () => {
    expect(
      check(
        'src/math.js',
        'export function add(a, b) {\n  return (globalThis.__mootant?.hit("m1") ? (a +) : (a + b))\n}\n',
      ),
    ).toBe('Unexpected token')
  })

  it('rejects a text that parses alone but not where it stands', () => {
    expect(
      check(
        'a.js',
        'export function load() {\n  return (globalThis.__mootant?.hit("m1") ? (await read()) : (read()))\n}\n',
      ),
    ).toBe(
      '`await` is only allowed within async functions and at the top levels of modules',
    )
  })

  it('rejects a jump without a target, which only the whole file shows', () => {
    expect(
      check(
        'a.ts',
        'function f() {\n  { if (globalThis.__mootant?.hit("m1")) {break} else {work()} }\n}\n',
      ),
    ).toBe('Illegal break statement')
  })

  it('accepts a CommonJS file with a return at the top level', () => {
    expect(
      check(
        'a.js',
        'if (!process.env.CI) return\nmodule.exports = (globalThis.__mootant?.hit("m1") ? (2) : (1))\n',
      ),
    ).toBeNull()
  })

  it('parses each script block of a component', () => {
    expect(
      check(
        'a.vue',
        '<script setup>\nlet a = (globalThis.__mootant?.hit("m1") ? (1 +) : (1))\n</script>\n<template>{{ a }}</template>\n',
      ),
    ).toBe('Unexpected token')
    expect(
      check(
        'a.astro',
        '---\nif (!Astro.props.a) return\nlet b = (globalThis.__mootant?.hit("m1") ? (1) : (2))\n---\n<p>{b}</p>\n',
      ),
    ).toBeNull()
  })

  it('leaves an error the original text has too to it', () => {
    let switched = BROKEN_VUE.replace(
      'return 1',
      'return (globalThis.__mootant?.hit("m1") ? (2) : (1))',
    )

    expect(check('a.vue', switched)).toBe('Expected `}` but found `EOF`')
    expect(check('a.vue', switched, BROKEN_VUE)).toBeNull()
    expect(
      check('a.vue', switched.replace('? (2)', '? (await b)'), BROKEN_VUE),
    ).toBe(
      '`await` is only allowed within async functions and at the top levels of modules',
    )
  })
})
