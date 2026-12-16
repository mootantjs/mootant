import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { readReplacementText } from '../../../core/generate/read-replacement-text'
import { groupReplacement } from '../../../core/generate/group-replacement'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Replacement of a node in a snippet.
 */
interface Case {
  /**
   * Type and source text of the replaced node.
   */
  found: { type: Node['type']; text: string }

  /**
   * File name, which picks the language; `example.ts` when omitted.
   */
  file?: string

  /**
   * Text of the replacement.
   */
  text: string

  /**
   * Text of the snippet.
   */
  code: string
}

/**
 * Groups the replacement of a node found by its type and text.
 *
 * @param entry - Snippet, replaced node and replacement text.
 * @param custom - Whether a plugin mutator wrote the replacement, which then
 *   comes with its reading.
 * @returns The text after grouping.
 */
function group(entry: Case, custom: boolean): string {
  let { parsed, find, tree } = createTestFile(entry.code, entry.file)
  let node = find(entry.found.type, entry.found.text)
  let file = { parsed, tree }
  return groupReplacement(
    { text: entry.text, node },
    file,
    custom ? readReplacementText(entry.text, node, file) : undefined,
  ).text
}

describe('groupReplacement', () => {
  it.each<{ expected: string } & Case>([
    {
      found: { type: 'BinaryExpression', text: 'b & c' },
      code: 'x = a ^ b & c',
      expected: '(b | c)',
      text: 'b | c',
    },
    {
      found: { type: 'BinaryExpression', text: 'a & b' },
      code: 'x = a & b & c',
      expected: '(a | b)',
      text: 'a | b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a < b' },
      code: 'x = q === a < b',
      expected: '(a != b)',
      text: 'a != b',
    },
    {
      found: { type: 'LogicalExpression', text: 'a ?? b' },
      code: 'x = a ?? b ?? c',
      expected: '(a || b)',
      text: 'a || b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a < b' },
      code: 'x = a < b as boolean',
      expected: '(a != b)',
      text: 'a != b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a < b' },
      code: 'x = a < b satisfies boolean',
      expected: '(a != b)',
      text: 'a != b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(flag ? c : d)',
      text: 'flag ? c : d',
      code: 'x = a + b',
    },
    {
      found: { type: 'BinaryExpression', text: 'b & (yield c)' },
      code: 'function* f() { x = a ^ b & (yield c) }',
      expected: '(b | (yield c))',
      text: 'b | (yield c)',
    },
    {
      found: { text: 'b & read(<Mask />)', type: 'BinaryExpression' },
      code: 'x = a ^ b & read(<Mask />)',
      expected: '(b | read(<Mask />))',
      text: 'b | read(<Mask />)',
      file: 'example.tsx',
    },
    {
      found: { type: 'BinaryExpression', text: 'b & c' },
      code: 'x = a ^ b & c',
      expected: '(b | c)',
      file: 'example.js',
      text: 'b | c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c + d)',
      code: 'x = -b',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c + d)',
      code: 'x = <T>b',
      text: 'c + d',
    },
    {
      code: 'async function f() { x = await b }',
      found: { type: 'Identifier', text: 'b' },
      expected: '(c || d)',
      text: 'c || d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c, d)',
      code: 'fn(b)',
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c, d)',
      code: 'x = [b]',
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c + d)',
      code: 'x = b.y',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c?.d)',
      code: 'x = b.y',
      text: 'c?.d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(new C)',
      code: 'x = b.y',
      text: 'new C',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c || d)',
      code: 'x = b()',
      text: 'c || d',
    },
    {
      found: { type: 'Identifier', text: 'B' },
      code: 'x = new B()',
      expected: '(c())',
      text: 'c()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c + d)',
      code: 'x = b`t`',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c || d)',
      code: 'x = b!',
      text: 'c || d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'class A extends b {}',
      expected: '(c || d)',
      text: 'c || d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c ? d : e)',
      code: 'x = b ? 1 : 2',
      text: 'c ? d : e',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = a ? b : 2',
      expected: '(c, d)',
      text: 'c, d',
    },
    {
      found: { type: 'MemberExpression', text: 'a?.b' },
      expected: '(c + d)',
      code: 'x = -a?.b',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '({})',
      code: 'b.y()',
      text: '{}',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(function () {})',
      text: 'function () {}',
      code: 'b.y()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'f = () => b.y',
      expected: '({})',
      text: '{}',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'export default b',
      expected: '(class {})',
      text: 'class {}',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'for (x = f(b); ;) {}',
      expected: '(c in d)',
      text: 'c in d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c +)',
      code: 'x = a + b',
      text: 'c +',
    },
    {
      code: 'function f(a, await, c) { return a ^ await & c }',
      found: { type: 'BinaryExpression', text: 'await & c' },
      expected: '(await | c)',
      file: 'example.cjs',
      text: 'await | c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(/* note */ { value: 1 })',
      text: '/* note */ { value: 1 }',
      code: 'f = () => b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(// note\n{})',
      text: '// note\n{}',
      code: 'b.y()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(/* note */ class {})',
      text: '/* note */ class {}',
      code: 'export default b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(let[0])',
      text: 'let[0]',
      code: 'b.y()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '({ a } = c)',
      code: 'f = () => b',
      text: '{ a } = c',
    },
    {
      expected: '(async /* note */ function () {})',
      found: { type: 'Identifier', text: 'b' },
      text: 'async /* note */ function () {}',
      code: 'b.y()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c), (d)',
      text: 'c), (d',
      code: 'fn(b)',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = new b.C()',
      expected: '(c())',
      text: 'c()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = new b`t`()',
      expected: '(c())',
      text: 'c()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = new b!()',
      expected: '(c())',
      text: 'c()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(f<T>)',
      code: 'x = b + c',
      text: 'f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(f<T>)',
      code: 'x = -b + 1',
      text: 'f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(f<T>)',
      code: 'x = b.y',
      text: 'f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = a | b | d',
      expected: '(c as T)',
      text: 'c as T',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = b ? +y : z',
      expected: '(c as T)',
      text: 'c as T',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c | d as T)',
      text: 'c | d as T',
      code: 'x = b | e',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c || d satisfies T)',
      text: 'c || d satisfies T',
      code: 'x = b ? +y : z',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(typeof f<T>)',
      text: 'typeof f<T>',
      code: 'x = b + 1',
    },
    {
      code: 'async function g() { x = b + 1 }',
      found: { type: 'Identifier', text: 'b' },
      expected: '(await f<T>)',
      text: 'await f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(<U>f<T>)',
      code: 'x = b + 1',
      text: '<U>f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(new F<T>)',
      code: 'x = b + 1',
      text: 'new F<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      expected: '(<B />)',
      code: 'x = b.y',
      text: '<B />',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      expected: '(<></>)',
      code: 'x = b()',
      text: '<></>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(-c)',
      code: 'x = -b',
      text: '-c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(++c)',
      code: 'x = +b',
      text: '++c',
    },
    {
      found: { type: 'UpdateExpression', text: '++b' },
      expected: '(--b)',
      code: 'x = -++b',
      text: '--b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'function* g() { x = yield b }',
      expected: '(// next\nc.d)',
      text: '// next\nc.d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'function f() { return b.y }',
      expected: '(// next\nc.d)',
      text: '// next\nc.d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'function f() { throw b }',
      expected: '(\nc)',
      text: '\nc',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c.d\n)',
      code: 'x = b as T',
      text: 'c.d\n',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c() /* a\nb */)',
      text: 'c() /* a\nb */',
      code: 'x = b!',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      expected: '(<B />)',
      code: 'x = b < c',
      text: '<B />',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(c + <></>)',
      file: 'example.tsx',
      code: 'x = b < d',
      text: 'c + <></>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      expected: '(@dec class {})',
      text: '@dec class {}',
      code: 'b.y()',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(a <= b, c > (d))',
      expected: '(a < b)',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'c >= (d)' },
      code: 'f(a < b, c >= (d))',
      expected: '(c > (d))',
      text: 'c > (d)',
    },
    {
      found: { type: 'BinaryExpression', text: 'i <= lo' },
      code: 'x = [i <= lo, i > (lo + hi) / 2]',
      expected: '(i < lo)',
      text: 'i < lo',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(x = a <= b, c > (d))',
      expected: '(a < b)',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'x = (a <= b, c > (d))',
      expected: '(a < b)',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'new C(...a <= b, c > `d`)',
      expected: '(a < b)',
      text: 'a < b',
    },
  ])('wraps $text in place of $found.text in $code', entry => {
    expect([group(entry, false), group(entry, true)]).toStrictEqual([
      entry.expected,
      entry.expected,
    ])
  })

  it.each<Case>([
    {
      found: { type: 'BinaryExpression', text: 'b & c' },
      code: 'x = a ^ (b & c)',
      text: 'b | c',
    },
    {
      found: { type: 'BinaryExpression', text: 'a < b' },
      code: 'x = q === a < b',
      text: 'a <= b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a < b' },
      code: 'x = q === a < b',
      text: 'false',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'c ? d : e',
      code: 'x = b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'c + d',
      code: 'fn(b)',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'f = () => b',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'function f() { return b }',
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'if (b) {}',
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: `x = \`\${b}\``,
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = a[b]',
      text: 'c, d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = -b',
      text: '!c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = b.y',
      text: 'c()',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = b ? 1 : 2',
      text: 'c || d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'b.y()',
      text: 'c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'for (x = b; ;) {}',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'for (;;) { x = b }',
      text: 'c in d',
    },
    {
      found: { type: 'TSAsExpression', text: 'a as T' },
      code: 'x = a as T as U',
      text: 'a as T',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: '/* note */ c',
      code: 'f = () => b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: "'value'",
      code: 'fn(b)',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'if (b) {}',
      text: 'c + d',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      code: 'render(b)',
      text: '<B />',
    },
    {
      found: { type: 'ExpressionStatement', text: 'b.y()' },
      code: 'b.y()',
      text: ';',
    },
    {
      found: { type: 'TSNumberKeyword', text: 'number' },
      code: 'let n: number = 1',
      text: 'string',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'export default b',
      text: '{}',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'function () {}',
      code: 'f = () => b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'async function () {}',
      code: 'f = () => b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'async () => c',
      code: 'b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'let',
      code: 'b',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'f = () => b',
      text: 'let[0]',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'c + d',
      code: 'b',
    },
    {
      found: { type: 'ArrayExpression', text: '[a, b]' },
      code: 'useEffect(f, [a, b])',
      text: '[]',
    },
    {
      found: { type: 'ArrayExpression', text: '[a]' },
      code: 'x = [a] as const',
      text: '[]',
    },
    {
      found: { type: 'ArrayExpression', text: '[a]' },
      code: 'x = [a]!',
      text: '[]',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'fn(b)',
      text: '{}',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'c as T',
      code: 'fn(b)',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = a ? b : d',
      text: 'c as T',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'fn(b)',
      text: 'f<T>',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: 'new F<T>()',
      code: 'x = b + 1',
    },
    {
      found: { type: 'Identifier', text: 'B' },
      code: 'x = new B()',
      text: '(c())',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      code: 'x = -b',
      text: '<B />',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = -b',
      text: '+c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = - b',
      text: '-c',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      text: '// note\nc',
      code: 'fn(b)',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      code: 'x = b + 1',
      text: 'c\n',
    },
    {
      found: { type: 'Identifier', text: 'b' },
      file: 'example.tsx',
      code: 'x = b <= c',
      text: '<B />',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(a <= b, c > (d))',
      file: 'example.js',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(a <= b, c >= (d))',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(a <= b, c > d)',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(a <= b, () => d)',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'c >= (d)' },
      code: 'f(a, c >= (d))',
      text: 'c > (d)',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f([a <= b], c > (d))',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f((a <= b), c > (d))',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f({ k: a <= b }, c > (d))',
      text: 'a < b',
    },
    {
      found: { type: 'BinaryExpression', text: 'a <= b' },
      code: 'f(() => { a <= b }, c > (d))',
      text: 'a < b',
    },
  ])('keeps $text in place of $found.text in $code', entry => {
    expect([group(entry, false), group(entry, true)]).toStrictEqual([
      entry.text,
      entry.text,
    ])
  })
})
