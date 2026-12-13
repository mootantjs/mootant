import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { readReplacementText } from '../../../core/generate/read-replacement-text'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Text written in place of a node of a snippet.
 */
interface Case {
  /**
   * Type and source text of the replaced node.
   */
  found: { type: Node['type']; text: string }

  /**
   * File name, which picks the language and the source type; `example.ts` when
   * omitted.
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
 * Reads the text of a replacement of a node found by its type and text.
 *
 * @param entry - Snippet, replaced node and replacement text.
 * @returns What the text reads as, or null.
 */
function read(entry: Case): Node | null {
  let { parsed, find, tree } = createTestFile(entry.code, entry.file)
  let node = find(entry.found.type, entry.found.text)
  return readReplacementText(entry.text, node, { parsed, tree })
}

describe('readReplacementText', () => {
  it('reads the text of an expression as one expression in parentheses', () => {
    let found = { type: 'Identifier', text: 'x' } as const

    expect(read({ code: 'let y = 2 * x', text: 'a + b', found })).toMatchObject(
      { type: 'BinaryExpression' },
    )
    expect(read({ code: 'let y = 2 * x', text: 'a) + (b', found })).toBeNull()
    expect(read({ code: 'let y = f(x)', text: 'a) // note', found })).toBeNull()
  })

  it('reads the text of a statement as a statement list in braces', () => {
    let found = { type: 'ExpressionStatement', text: 'work()' } as const
    let code = 'function f() {\n  work()\n}'

    expect(read({ text: 'return 1; break', found, code })).toMatchObject({
      type: 'BlockStatement',
    })
    expect(read({ text: 'if (a {', found, code })).toBeNull()
  })

  it('reads await and yield as the nearest function around the node does', () => {
    let found = { type: 'Literal', text: '0' } as const

    expect(
      read({
        code: 'function* f(await) { return 0 }',
        file: 'example.cjs',
        text: 'yield await',
        found,
      }),
    ).toMatchObject({ argument: { name: 'await' }, type: 'YieldExpression' })
    expect(
      read({
        code: 'async function f() { return () => 0 }',
        file: 'example.mjs',
        text: 'await a',
        found,
      }),
    ).toBeNull()
    expect(
      read({
        code: 'let f = async () => 0',
        file: 'example.mjs',
        text: 'await a',
        found,
      }),
    ).toMatchObject({ type: 'AwaitExpression' })
  })

  it('reads await at the top level as a module or a script does', () => {
    let found = { type: 'Literal', text: '0' } as const

    expect(
      read({ file: 'example.mjs', code: 'let y = 0', text: 'await a', found }),
    ).toMatchObject({ type: 'AwaitExpression' })
    expect(
      read({
        file: 'example.cjs',
        code: 'let y = 0',
        text: 'await + 1',
        found,
      }),
    ).toMatchObject({ type: 'BinaryExpression', left: { name: 'await' } })
  })

  it('reads the text in the language of the program', () => {
    let found = { type: 'Identifier', text: 'x' } as const

    expect(read({ code: 'let y = f(x)', text: '<span />', found })).toBeNull()
    expect(
      read({
        code: 'let y = f(x)',
        file: 'example.tsx',
        text: '<span />',
        found,
      }),
    ).toMatchObject({ type: 'JSXElement' })
  })

  it('reads the text for a node outside the runtime code as at the top level', () => {
    expect(
      read({
        found: { type: 'TSNumberKeyword', text: 'number' },
        code: 'let n: number = 1',
        text: 'string',
      }),
    ).toMatchObject({ type: 'Identifier' })
  })
})
