import { describe, expect, it, vi } from 'vitest'

import { replaceValue } from '../../../../adapters/bun/preload/replace-value'

describe('replaceValue', () => {
  it.each([
    { configurable: false, enumerable: true },
    { configurable: true, enumerable: false },
  ])('keeps how a field can be read and changed: %o', flags => {
    let target = Object.defineProperty({}, 'field', {
      ...flags,
      writable: true,
      value: 1,
    })
    replaceValue(target, 'field', 2)

    expect(Object.getOwnPropertyDescriptor(target, 'field')).toStrictEqual({
      ...flags,
      writable: true,
      value: 2,
    })
  })

  it('gives an accessor the value through its setter', () => {
    let accessor = {
      set: vi.fn<(value: unknown) => void>(),
      configurable: true,
      enumerable: true,
      get: () => 1,
    }
    let target = Object.defineProperty({}, 'field', accessor)
    replaceValue(target, 'field', 2)

    expect(accessor.set.mock.calls).toStrictEqual([[2]])
    expect(Object.getOwnPropertyDescriptor(target, 'field')).toStrictEqual(
      accessor,
    )
  })

  it.each<[string, PropertyDescriptor]>([
    ['an accessor without a setter', { get: () => 1 }],
    ['a field that cannot be written', { writable: false, value: 1 }],
  ])('makes %s one that can be written', (_, descriptor) => {
    let target = Object.defineProperty({}, 'field', {
      ...descriptor,
      configurable: true,
      enumerable: true,
    })
    replaceValue(target, 'field', 2)

    expect(Object.getOwnPropertyDescriptor(target, 'field')).toStrictEqual({
      configurable: true,
      enumerable: true,
      writable: true,
      value: 2,
    })
  })

  it('gives an object a field of its own for an inherited one, which no list shows', () => {
    let parent = { field: 1 }
    let target = Object.create(parent) as typeof parent
    replaceValue(target, 'field', 2)

    expect([parent.field, target.field]).toStrictEqual([1, 2])
    expect(Object.keys(target)).toStrictEqual([])
  })

  it('leaves a field that cannot change', () => {
    let target = Object.freeze({ field: 1 })
    replaceValue(target, 'field', 2)

    expect(target.field).toBe(1)
  })
})
