import { describe, expect, it } from 'vitest'

import { resolveRelativeId } from '../../../core/plugins/resolve-relative-id'

describe('resolveRelativeId', () => {
  it.each([
    ['./no-await', 'acme/all', 'acme/no-await'],
    ['./recommended', 'acme/no-await', 'acme/recommended'],
    ['./string-literal', 'strict', 'string-literal'],
  ])('resolves %j written by %j to %j', (id, owner, expected) => {
    expect(resolveRelativeId(id, owner)).toBe(expected)
  })

  it.each(['acme/no-await', 'string-literal', '../no-await', '.no-await'])(
    'keeps %j',
    id => {
      expect(resolveRelativeId(id, 'acme/all')).toBe(id)
    },
  )
})
