import { describe, expect, it } from 'vitest'

import { isAccessorFree } from '../../../core/syntax/is-accessor-free'
import { createTestFile } from '../../helpers/create-test-file'

describe('isAccessorFree', () => {
  it.each<[string, boolean]>([
    ['enabled', true],
    ['!enabled && count > 1', true],
    ['(enabled as Options["enabled"])', true],
    ['value as { [Symbol.iterator](): Iterator<number> } | undefined', true],
    ['(value satisfies { [Symbol.iterator]: unknown })', true],
    ['load<{ [Symbol.iterator]: unknown }>', true],
    ['cursor.ready as { [Symbol.iterator]: unknown }', false],
    ['cursor.ready', false],
    ['cursor?.ready', false],
    ['cursor[key]', false],
    ['this.ready', false],
    ['enabled && !cursor.ready', false],
    ['cache.has(key)', false],
    ['isReady()', false],
    ['count++', false],
  ])('answers %s with %s', (source, expected) => {
    let { find } = createTestFile(`x = ${source}`)

    expect(isAccessorFree(find('AssignmentExpression').right)).toBe(expected)
  })
})
