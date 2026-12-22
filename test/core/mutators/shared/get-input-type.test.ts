import { describe, expect, it } from 'vitest'

import { getInputType } from '../../../../core/mutators/shared/get-input-type'

describe('getInputType', () => {
  it.each<[string, string]>([
    ['checkbox', 'checkbox'],
    ['Email', 'email'],
    ['DATETIME-LOCAL', 'datetime-local'],
    ['hidden', 'hidden'],
    ['text', 'text'],
    ['', 'text'],
    ['datetime', 'text'],
    ['check box', 'text'],
  ])('reads the type %o as %s', (value, expected) => {
    expect(getInputType(value)).toBe(expected)
  })
})
