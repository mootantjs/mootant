import { describe, expect, it } from 'vitest'

import { nameNodeType } from '../../../core/text/name-node-type'

describe('nameNodeType', () => {
  it.each([
    { expected: 'an ArrayPattern', type: 'ArrayPattern' },
    { expected: 'an ExpressionStatement', type: 'ExpressionStatement' },
    { expected: 'an Identifier', type: 'Identifier' },
    { expected: 'an ObjectExpression', type: 'ObjectExpression' },
    { expected: 'an UpdateExpression', type: 'UpdateExpression' },
    { expected: 'a UnaryExpression', type: 'UnaryExpression' },
    { expected: 'a MemberExpression', type: 'MemberExpression' },
    { expected: 'a JSXElement', type: 'JSXElement' },
  ])('gives "$expected" for $type', ({ expected, type }) => {
    expect(nameNodeType(type)).toBe(expected)
  })
})
