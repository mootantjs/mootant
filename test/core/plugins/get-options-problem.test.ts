import { describe, expect, it } from 'vitest'

import type { MutatorSetting } from '../../../types/mutator/mutator-setting'

import { getOptionsProblem } from '../../../core/plugins/get-options-problem'
import { corePlugin } from '../../../core/plugins/core-plugin'

describe('getOptionsProblem', () => {
  it.each<[string, MutatorSetting, string | null]>([
    ['assignment-operator', 'on', null],
    ['assignment-operator', 'off', null],
    ['assignment-operator', ['on', {}], null],
    ['assignment-operator', ['on', { nullishSwap: 'always' }], null],
    [
      'logical-operator',
      ['on', { nullishSwap: 'distinguishing', nullishNormalization: true }],
      null,
    ],
    ['string-literal', ['on', { caseTests: false }], null],
    ['jsx-element', ['on', {}], null],
    [
      'assignment-operator',
      ['on', { nullishSwaps: 'always' }],
      '"nullishSwaps" is not an option (did you mean "nullishSwap"?)',
    ],
    [
      'string-literal',
      ['on', { unrelatedThing: true }],
      '"unrelatedThing" is not an option',
    ],
    [
      'string-literal',
      ['on', { toString: true }],
      '"toString" is not an option',
    ],
    ['boolean-literal', ['on', { deep: true }], '"deep" is not an option'],
    [
      'assignment-operator',
      ['on', { nullishSwap: 'never' }],
      '"nullishSwap" is not "distinguishing" or "always"',
    ],
    [
      'logical-operator',
      ['on', { nullishSwap: true }],
      '"nullishSwap" is not "distinguishing" or "always"',
    ],
    [
      'logical-operator',
      ['on', { nullishNormalization: 'yes' }],
      '"nullishNormalization" is not true or false',
    ],
    [
      'string-literal',
      ['on', { caseTests: 'yes' }],
      '"caseTests" is not true or false',
    ],
    [
      'string-literal',
      ['on', { jsxAttributes: true }],
      '"jsxAttributes" is not an option',
    ],
    ['jsx-element', ['on', { text: true }], '"text" is not an option'],
    ['acme/swap', ['on', { anything: 1 }], null],
    ['constructor', ['on', { deep: true }], null],
  ])('describes the options of %s in %o', (id, setting, expected) => {
    expect(getOptionsProblem(id, setting)).toBe(expected)
  })

  it.each(Object.entries(corePlugin.mutators))(
    'accepts the default options of %s',
    (id, mutator) => {
      expect(
        getOptionsProblem(id, ['on', mutator.meta.defaultOptions ?? {}]),
      ).toBeNull()
    },
  )

  it('accepts the options of the built-in presets', () => {
    let settings = Object.values(corePlugin.presets!).flatMap(preset =>
      Object.entries(preset.mutators),
    )

    expect(
      settings.filter(
        ([id, setting]) => getOptionsProblem(id, setting) !== null,
      ),
    ).toStrictEqual([])
  })
})
