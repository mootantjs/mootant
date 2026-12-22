import { describe, expect, it } from 'vitest'

import { isPluginMutator } from '../../../core/plugins/is-plugin-mutator'

describe('isPluginMutator', () => {
  it.each<[string, boolean]>([
    ['react/effect-dependencies', true],
    ['local/my-mutator', true],
    ['array-element', false],
    ['string-literal', false],
  ])('answers %s with %s', (id, expected) => {
    expect(isPluginMutator(id)).toBe(expected)
  })
})
