import type { CallExpression, Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { findListRemoval } from '../../../core/generate/find-list-removal'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Finds an argument of a call by its source text.
 *
 * @param call - Call whose arguments are searched.
 * @param text - Source text of the argument.
 * @param source - Source of the file of the call.
 * @returns First argument with that text.
 */
function findArgument(
  call: CallExpression,
  text: string,
  source: string,
): Node {
  return call.arguments.find(
    argument => source.slice(argument.start, argument.end) === text,
  )!
}

describe('findListRemoval', () => {
  it('reads the removal of an array element', () => {
    let { find, tree } = createTestFile('x = [a, b]')
    let list = find('ArrayExpression')

    expect(
      findListRemoval(tree, { node: find('Identifier', 'b'), text: '' }, false),
    ).toStrictEqual({
      kind: 'element',
      target: list,
      narrow: true,
      copies: 0,
      index: 1,
      list,
    })
  })

  it('replaces the whole array for every element of an array with a hole', () => {
    let { find, tree } = createTestFile('x = [a, , b, c]')
    let list = find('ArrayExpression')

    expect(
      findListRemoval(tree, { node: find('Identifier', 'b'), text: '' }, false),
    ).toStrictEqual({
      kind: 'element',
      narrow: false,
      target: list,
      copies: 3,
      index: 2,
      list,
    })
  })

  it.each([
    { source: 'x = { a, b: 1 }', member: 'b: 1', narrow: true, copies: 0 },
    {
      source: 'x = { a, get b() { return 1 }, set b(v) {} }',
      member: 'get b() { return 1 }',
      narrow: false,
      copies: 2,
    },
    {
      source: 'x = { a, b: 1, get c() { return 1 } }',
      member: 'b: 1',
      narrow: true,
      copies: 1,
    },
  ])(
    'reads the removal of $member from an object literal',
    ({ source, member, narrow, copies }) => {
      let { find, tree } = createTestFile(source)
      let list = find('ObjectExpression')

      expect(
        findListRemoval(
          tree,
          { node: find('Property', member), text: '' },
          false,
        ),
      ).toStrictEqual({
        kind: 'property',
        target: list,
        index: 1,
        narrow,
        copies,
        list,
      })
    },
  )

  it('replaces the whole literal for every removal in a Svelte template', () => {
    let { find, tree } = createTestFile('x = [a, b]')
    let list = find('ArrayExpression')

    expect(
      findListRemoval(tree, { node: find('Identifier', 'b'), text: '' }, true),
    ).toStrictEqual({
      kind: 'element',
      narrow: false,
      target: list,
      copies: 2,
      index: 1,
      list,
    })
  })

  it('reads each literal once for all its removals', () => {
    let { find, tree } = createTestFile('x = { get a() { return 1 }, b: 2 }')
    let first = findListRemoval(
      tree,
      {
        node: find('Property', 'get a() { return 1 }'),
        text: '',
      },
      false,
    )
    let second = findListRemoval(
      tree,
      {
        node: find('Property', 'b: 2'),
        text: '',
      },
      false,
    )

    expect([first, second]).toMatchObject([
      { narrow: false, copies: 1 },
      { narrow: true, copies: 1 },
    ])
  })

  it.each([
    { source: 'f(a, b)', argument: 'b', index: 1 },
    { source: 'f(...a, b)', argument: '...a', index: 0 },
    { source: 'f((a), b)', argument: '(a)', index: 0 },
    { source: 'f<T>(a, b)', argument: 'a', index: 0 },
    { source: 'x = f(a)?.b', argument: 'a', index: 0 },
  ])(
    'reads the removal of $argument from the call in $source',
    ({ argument, source, index }) => {
      let { tree, find } = createTestFile(source)
      let call = find('CallExpression')

      expect(
        findListRemoval(
          tree,
          { node: findArgument(call, argument, source), text: '' },
          false,
        ),
      ).toStrictEqual({ kind: 'argument', target: call, list: call, index })
    },
  )

  it('reads the removal of an argument from a new expression', () => {
    let { tree, find } = createTestFile('x = new Foo(a)')
    let call = find('NewExpression')

    expect(
      findListRemoval(tree, { node: call.arguments[0]!, text: '' }, true),
    ).toStrictEqual({ kind: 'argument', target: call, list: call, index: 0 })
  })

  it.each([
    { source: 'x = f?.(a, b)', root: 'f?.(a, b)' },
    { source: 'x = a?.b(c, d).e', root: 'a?.b(c, d).e' },
    { source: 'x = (a?.b(c, d)).e', root: 'a?.b(c, d)' },
  ])(
    'replaces the chain $root for a removal from a call it can skip',
    ({ source, root }) => {
      let { tree, find } = createTestFile(source)
      let call = find('CallExpression')

      expect(
        findListRemoval(tree, { node: call.arguments[1]!, text: '' }, false),
      ).toStrictEqual({
        target: find('ChainExpression', root),
        kind: 'argument',
        list: call,
        index: 1,
      })
    },
  )

  it.each([
    { source: 'x = [a, b]', node: 'b', text: 'c' },
    { source: 'x = { a: b }', node: 'b', text: '' },
    { source: 'x = a + b', node: 'b', text: '' },
  ])(
    'finds no removal for $text in place of $node in $source',
    ({ source, node, text }) => {
      let { find, tree } = createTestFile(source)

      expect(
        findListRemoval(tree, { node: find('Identifier', node), text }, false),
      ).toBeNull()
    },
  )

  it('finds no removal for a node outside the runtime tree', () => {
    let { tree } = createTestFile('x = [a, b]')
    let other = createTestFile('x = [a, b]')

    expect(
      findListRemoval(
        tree,
        { node: other.find('Identifier', 'b'), text: '' },
        false,
      ),
    ).toBeNull()
  })
})
