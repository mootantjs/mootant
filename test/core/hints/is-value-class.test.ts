import { describe, expect, it } from 'vitest'

import { isValueClass } from '../../../core/hints/is-value-class'

describe('isValueClass', () => {
  it.each(['Date', 'Map', 'Set'])('accepts %s', name => {
    expect(isValueClass(name)).toBe(true)
  })

  it.each([
    'ReadonlyMap',
    'ReadonlySet',
    'constructor',
    'toString',
    'WeakMap',
    'WeakSet',
    'Object',
    'RegExp',
    'Array',
    'Error',
    'date',
    '',
  ])('rejects "%s"', name => {
    expect(isValueClass(name)).toBe(false)
  })
})
