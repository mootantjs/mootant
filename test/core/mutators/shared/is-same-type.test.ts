import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { isSameType } from '../../../../core/mutators/shared/is-same-type'
import { createTestContext } from '../../../helpers/create-test-context'

/**
 * Compares the types of two parameters.
 *
 * @param first - Text of a type.
 * @param second - Text of another type.
 * @returns The answer of the rule.
 */
function check(first: string, second: string): boolean {
  let { find } = createTestContext(`let f = (a: ${first}, b: ${second}) => 1`)
  let [left, right] = find('ArrowFunctionExpression').params.map(
    (parameter: Node) =>
      parameter.type === 'Identifier' ? parameter.typeAnnotation : null,
  )
  return isSameType(left!, right!)
}

describe('isSameType', () => {
  it.each([
    ['string', 'string'],
    ['Map<string,number>', 'Map< string, number >'],
    ['{ id: string; name: string }', '{\n  id: string,\n  name: string\n}'],
    ["'a' | 'b'", "| 'a'\n| 'b'"],
    ['/* px */ number', 'number'],
    ['1n', '1n'],
    ["'not found'", "'not found'"],
    ['typeof A', 'typeof  A'],
  ])('accepts one type: %s and %s', (first, second) => {
    expect(check(first, second)).toBe(true)
  })

  it.each([
    ['string', 'number'],
    ["'not found'", "'notfound'"],
    [`\`a \${B}\``, `\`a\${B}\``],
    ['typeof A', 'typeofA'],
    ['keyof A', 'keyofA'],
    ['1n', '2n'],
    ['{ start: A }', '{ end: A }'],
    ['{ id: A }', '{ id?: A }'],
    ['A[]', 'readonly A[]'],
    ['A | B', 'A & B'],
  ])('refuses two types: %s and %s', (first, second) => {
    expect(check(first, second)).toBe(false)
  })
})
