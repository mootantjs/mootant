import { describe, expect, it } from 'vitest'

import { isNode } from '../../../core/tree/is-node'

describe('isNode', () => {
  it('accepts an object with a string type', () => {
    expect(isNode({ type: 'Identifier', name: 'a' })).toBe(true)
  })

  it.each([
    [null],
    [undefined],
    ['Identifier'],
    [1],
    [[]],
    [{ pattern: 'a', flags: 'u' }],
    [{ type: 1 }],
  ])('refuses %j', value => {
    expect(isNode(value)).toBe(false)
  })
})
