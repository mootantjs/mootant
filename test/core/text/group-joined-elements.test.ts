import type { ExpressionStatement } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { ListExpression } from '../../../types/syntax/list-expression'

import { groupJoinedElements } from '../../../core/text/group-joined-elements'
import { unwrapExpression } from '../../../core/tree/unwrap-expression'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Finds the parentheses for the removal of an element of the list that a
 * snippet is.
 *
 * @param source - Text of the list expression.
 * @param index - Position of the removed element.
 * @param file - File name, which picks the language.
 * @returns Text each edit replaces and the text it writes.
 */
function group(source: string, index: number, file = 'example.ts'): string[][] {
  let { parsed } = createTestFile(source, file)
  let [statement] = parsed.program.body
  let list = unwrapExpression(
    (statement as ExpressionStatement).expression,
  ) as ListExpression
  return groupJoinedElements(parsed, list, index).map(edit => [
    source.slice(edit.start, edit.end),
    edit.text,
  ])
}

describe('groupJoinedElements', () => {
  it.each<[string, number, string[][]]>([
    ['f(a < b, x + 1, c > (d))', 1, [['a < b', '(a < b)']]],
    ['f(...a < b, x + 1, c > (d))', 1, [['a < b', '(a < b)']]],
    ['[, i < lo, x + 1, i > (y)]', 2, [['i < lo', '(i < lo)']]],
    [
      "f(a < b, '<', x + 1, c > (d))",
      2,
      [
        ['a < b', '(a < b)'],
        ["'<'", "('<')"],
      ],
    ],
    ['f(a < b, x + 1, c >\n d)', 1, [['a < b', '(a < b)']]],
  ])(
    'keeps the elements around the removal apart in %j at %i',
    (source, index, edits) => {
      expect(group(source, index)).toStrictEqual(edits)
    },
  )

  it.each([
    ['f(a < b, x + 1, c > d)', 1],
    ['f(a, x + 1, c > (d))', 1],
    ['f(a < b, x + 1, c)', 1],
    ['f(a < b, x + 1)', 1],
    ['({ a: x < y, b, c: z > (w) })', 1],
    ['f<T>(a, x + 1, c > (d))', 1],
    ['f(a /* < */, x + 1, c > (d))', 1],
    ['f(a < b, x + 1, c > (d))', 0],
    ['f(a < b, x + 1, c > (d))', 2],
  ])('joins nothing in %s', (source, index) => {
    expect(group(source, index)).toStrictEqual([])
  })

  it('joins nothing in JavaScript', () => {
    expect(group('f(a < b, x + 1, c > (d))', 1, 'example.js')).toStrictEqual([])
  })
})
