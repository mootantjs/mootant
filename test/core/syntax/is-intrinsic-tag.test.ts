import type { JSXElementName } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { isIntrinsicTag } from '../../../core/syntax/is-intrinsic-tag'

/**
 * Builds a simple tag.
 *
 * @param name - Text of the tag.
 * @returns The name node of the tag.
 */
function createIdentifier(name: string): JSXElementName {
  return { type: 'JSXIdentifier', name } as never
}

describe('isIntrinsicTag', () => {
  it.each<[string, boolean]>([
    ['div', true],
    ['linearGradient', true],
    ['my-element', true],
    ['My-element', true],
    ['Button', false],
    ['_div', false],
    ['$x', false],
  ])('reads <%s> as built-in: %s', (name, expected) => {
    expect(isIntrinsicTag(createIdentifier(name))).toBe(expected)
  })

  it('reads a namespaced tag as built-in', () => {
    expect(
      isIntrinsicTag({
        namespace: createIdentifier('svg'),
        name: createIdentifier('rect'),
        type: 'JSXNamespacedName',
      } as never),
    ).toBe(true)
  })

  it('reads a member tag as a component', () => {
    expect(
      isIntrinsicTag({
        property: createIdentifier('Panel'),
        object: createIdentifier('ui'),
        type: 'JSXMemberExpression',
      } as never),
    ).toBe(false)
  })
})
