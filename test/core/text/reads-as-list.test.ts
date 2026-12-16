import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { readsAsList } from '../../../core/text/reads-as-list'

describe('readsAsList', () => {
  it.each<[string, Node['type'], number]>([
    ['f(a, b)', 'CallExpression', 2],
    ['a?.(b, c)', 'CallExpression', 2],
    ['new C(a, b)', 'NewExpression', 2],
    ['[a, , b]', 'ArrayExpression', 3],
    ['a, b', 'SequenceExpression', 2],
    ['f((a < b), c > (d))', 'CallExpression', 2],
    ['f(a < b, c > d)', 'CallExpression', 2],
  ])('reads %s as a list', (text, type, count) => {
    expect(readsAsList(text, { count, type }, 'ts')).toBe(true)
  })

  it.each<[string, Node['type'], number]>([
    ['f(a < b, c > (d))', 'CallExpression', 2],
    ['new C(a < b, c > `d`)', 'NewExpression', 2],
    ['[i < lo, i > (y)]', 'ArrayExpression', 2],
    ['a < b, c > (d)', 'SequenceExpression', 2],
    ['f(a < b, c >\n d)', 'CallExpression', 2],
    ['f(a, b)', 'CallExpression', 3],
  ])('reads %s otherwise', (text, type, count) => {
    expect(readsAsList(text, { count, type }, 'ts')).toBe(false)
  })

  it('reads no type arguments in JavaScript', () => {
    expect(
      readsAsList(
        'f(a < b, c > (d))',
        { type: 'CallExpression', count: 2 },
        'js',
      ),
    ).toBe(true)
  })
})
