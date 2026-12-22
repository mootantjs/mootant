import { describe, expect, it } from 'vitest'

import { validateReplacement } from '../../../core/generate/validate-replacement'
import { createTestFile } from '../../helpers/create-test-file'

describe('validateReplacement', () => {
  it('rejects a node outside the runtime tree', () => {
    let { find, tree } = createTestFile("import a from 'm'")

    expect(validateReplacement(tree, find('Literal'))).toBe(
      'returned a replacement for a node outside the runtime code of the file.',
    )
  })

  it.each([
    {
      message:
        'cannot replace a VariableDeclaration node; replace an expression or a statement.',
      type: 'VariableDeclaration',
      source: 'let a = 1',
    },
    {
      message:
        'cannot replace an ArrayPattern node; replace an expression or a statement.',
      source: 'let [a] = [1]',
      type: 'ArrayPattern',
    },
  ] as const)(
    'rejects the $type node, which is neither an expression nor a statement',
    ({ message, source, type }) => {
      let { find, tree } = createTestFile(source)

      expect(validateReplacement(tree, find(type))).toBe(message)
    },
  )

  it('rejects an expression the mutant switch cannot wrap', () => {
    let { find, tree } = createTestFile('a = 1')

    expect(validateReplacement(tree, find('Identifier', 'a'))).toBe(
      'cannot replace an Identifier node in a position where Mootant cannot switch a mutant on.',
    )
  })

  it('rejects the body of a labeled statement', () => {
    let { find, tree } = createTestFile('outer: for (;;) {}')

    expect(validateReplacement(tree, find('ForStatement'))).toBe(
      'cannot replace the body of a labeled statement; replace the LabeledStatement.',
    )
  })

  it.each([
    { focus: { start: 3, text: '', end: 9 }, place: 'past the node end' },
    { focus: { start: 3, text: '', end: 4 }, place: 'before the node start' },
    { focus: { start: 6, text: '', end: 5 }, place: 'with its end first' },
  ])('rejects a focus $place', ({ focus }) => {
    let { find, tree } = createTestFile('x = /ab/')

    expect(validateReplacement(tree, find('Literal'), { focus })).toBe(
      'returned a focus outside the node it replaces.',
    )
  })

  it('accepts a focus inside the node', () => {
    let { find, tree } = createTestFile('x = /ab/')

    expect(
      validateReplacement(tree, find('Literal'), {
        focus: { start: 5, text: '', end: 6 },
      }),
    ).toBeNull()
  })

  it.each([
    { source: '<a b="c" />', text: '""' },
    { source: "<a b='' />", text: "'mootant'" },
    { source: '<a b:c="d" />', text: `'say "hi"'` },
  ])(
    'accepts $text in place of the quoted JSX attribute value of $source',
    ({ source, text }) => {
      let { find, tree } = createTestFile(source, 'example.tsx')

      expect(validateReplacement(tree, find('Literal'), { text })).toBeNull()
    },
  )

  it.each([
    { source: '<a b="c" />', text: undefined },
    { source: '<a b="c" />', text: 'null' },
    { source: '<a b="c" />', text: '("")' },
    { source: '<a b="c" />', text: '"a &amp; b"' },
    { source: String.raw`<a b="\d" />`, text: '""' },
    { source: '<a b="c &amp; d" />', text: '""' },
    { source: '<a b="c\nd" />', text: '""' },
    { source: '<button disabled="disabled" />', text: '""' },
    { source: '<my-input label="x" />', text: '""' },
    { source: '<a bool:hidden="0" />', text: '""' },
    { source: '<button onclick="save()" />', text: '""' },
    { source: '<b class="a  b" />', text: '""' },
    { source: '<input ref="field" />', text: '""' },
  ])(
    'rejects $text in place of the quoted JSX attribute value of $source',
    ({ source, text }) => {
      let { find, tree } = createTestFile(source, 'example.tsx')

      expect(validateReplacement(tree, find('Literal'), { text })).toBe(
        'cannot replace a Literal node in a position where Mootant cannot switch a mutant on.',
      )
    },
  )

  it('rejects a JSX element as the value of a JSX attribute', () => {
    let { find, tree } = createTestFile('<a b=<c /> />', 'example.tsx')

    expect(
      validateReplacement(tree, find('JSXElement', '<c />'), { text: '""' }),
    ).toBe(
      'cannot replace a JSXElement node in a position where Mootant cannot switch a mutant on.',
    )
  })

  it.each([
    {
      message:
        'cannot replace a JSXClosingElement node; replace the JSXElement to change both of its tags.',
      type: 'JSXClosingElement',
      source: '<a>b</a>',
    },
    {
      message:
        'cannot replace a JSXExpressionContainer node; replace an expression, a statement, or a JSX attribute, opening tag, child or element.',
      type: 'JSXExpressionContainer',
      source: '<a b={c} />',
    },
    {
      message:
        'cannot replace a JSXSpreadAttribute node; replace an expression, a statement, or a JSX attribute, opening tag, child or element.',
      type: 'JSXSpreadAttribute',
      source: '<a {...b} />',
    },
  ] as const)(
    'tells what to replace instead of a $type',
    ({ message, source, type }) => {
      let { find, tree } = createTestFile(source, 'example.tsx')

      expect(validateReplacement(tree, find(type))).toBe(message)
    },
  )

  it.each([
    { source: '<a><b /></a>', type: 'JSXElement', text: '<c />', nth: 1 },
    { source: '<a><>b</></a>', type: 'JSXFragment', text: '<>c</>', nth: 0 },
  ] as const)(
    'accepts a $type among the children of $source',
    ({ source, text, type, nth }) => {
      let { find, tree } = createTestFile(source, 'example.tsx')

      expect(
        validateReplacement(tree, find(type, undefined, nth), { text }),
      ).toBeNull()
    },
  )

  it.each([
    { source: 'function f() { a() }', slot: 'a function body', nth: 0 },
    { source: 'let f = () => { a() }', slot: 'an arrow body', nth: 0 },
    { source: 'try { a() } catch {}', slot: 'a try block', nth: 0 },
    { source: 'try {} catch { a() }', slot: 'a catch body', nth: 1 },
    { source: 'try {} finally { a() }', slot: 'a finally block', nth: 1 },
    { source: 'class A { m() { a() } }', slot: 'a method body', nth: 0 },
  ])('rejects a BlockStatement that is $slot', ({ source, nth }) => {
    let { find, tree } = createTestFile(source)

    expect(
      validateReplacement(tree, find('BlockStatement', undefined, nth)),
    ).toBe(
      'cannot replace a BlockStatement node in a position where Mootant cannot switch a mutant on.',
    )
  })

  it.each([
    { slot: 'a Program element', source: '{ a() }' },
    { source: 'if (a) { b() }', slot: 'an if branch' },
    { source: 'if (a) b(); else { c() }', slot: 'an else branch' },
    { source: 'while (a) { b() }', slot: 'a loop body' },
    { source: 'switch (a) { case 1: { b() } }', slot: 'a case consequent' },
    {
      source: 'class A { static { { a() } } }',
      slot: 'a static block element',
    },
    { source: 'namespace N { { a() } }', slot: 'a namespace element' },
  ])('accepts a BlockStatement that is $slot', ({ source }) => {
    let { find, tree } = createTestFile(source)

    expect(validateReplacement(tree, find('BlockStatement'))).toBeNull()
  })

  it.each([
    { type: 'BinaryExpression', source: 'x = a + 1' },
    { source: 'outer: for (;;) {}', type: 'LabeledStatement' },
    { type: 'ExpressionStatement', source: 'a()' },
    { type: 'ExpressionStatement', source: 'if (a) b()' },
  ] as const)('accepts a $type in $source', ({ source, type }) => {
    let { find, tree } = createTestFile(source)

    expect(validateReplacement(tree, find(type))).toBeNull()
  })
})
