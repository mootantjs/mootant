import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MutatorSetting } from '../../../types/mutator/mutator-setting'
import type { Plugin } from '../../../types/config/plugin'

import { prepareMutators } from '../../../core/config/prepare-mutators'

/**
 * Plugin with one mutator and one preset.
 */
const ACME: Plugin = {
  presets: {
    all: { mutators: { 'acme/zero': 'on' }, description: 'Everything.' },
  },
  mutators: { zero: { meta: { description: 'Zero.' }, create: () => ({}) } },
}

/**
 * Plugin with one mutator and a preset that sets the loggers.
 */
const LOGS: Plugin = {
  presets: {
    logs: {
      settings: { loggers: ['consola'] },
      description: 'Logs.',
      mutators: {},
    },
  },
  mutators: ACME.mutators,
}

/**
 * Checks the options of a mutator that takes only `round`, true or false.
 */
let checkRound = vi.fn<
  (options: Readonly<Record<string, unknown>>) => string | null
>(options => {
  let unknown = Object.keys(options).find(name => name !== 'round')
  if (unknown !== undefined) {
    return `"${unknown}" is not an option, use "round"`
  }
  return typeof options['round'] === 'boolean' ?
      null
    : '"round" is not true or false'
})

/**
 * Plugin whose mutator checks its options, with presets that give it right and
 * wrong ones.
 */
const ROUNDING: Plugin = {
  presets: {
    typo: {
      mutators: { './rounding': ['on', { rounds: true }] },
      description: 'A wrong option.',
    },
    nested: {
      description: 'The wrong option.',
      extends: ['./typo'],
      mutators: {},
    },
    recommended: {
      mutators: { './rounding': 'on' },
      description: 'Default options.',
    },
  },
  mutators: {
    rounding: {
      meta: {
        description: 'Removes a rounding call.',
        defaultOptions: { round: true },
        validateOptions: checkRound,
      },
      create: () => ({}),
    },
  },
}

/**
 * Plugin whose mutator needs an option that its defaults do not have.
 */
const NO_DEFAULTS: Plugin = {
  mutators: {
    rounding: {
      meta: {
        description: 'Removes a rounding call.',
        validateOptions: checkRound,
      },
      create: () => ({}),
    },
  },
}

/**
 * Where the mutator settings of the tests come from.
 */
const ORIGIN = 'mootant.config.ts'

/**
 * Lists the ids of the active mutators.
 *
 * @param prepared - Prepared mutators.
 * @param prepared.mutators - Active mutators.
 * @returns Mutator ids in rank order.
 */
function listIds(prepared: { mutators: { id: string }[] }): string[] {
  return prepared.mutators.map(mutator => mutator.id)
}

describe('prepareMutators', () => {
  beforeEach(() => {
    checkRound.mockClear()
  })

  it('turns on the mutators of the presets the run extends', () => {
    let prepared = prepareMutators({ extends: ['recommended'] }, ORIGIN)

    expect(prepared.settings).toStrictEqual({
      loggers: ['console', 'log', 'logger', '*Logger', 'debug'],
      coarseMutants: false,
      templates: true,
      timeouts: false,
    })
    expect(listIds(prepared)).toContain('string-literal')
    expect(prepared.knownMutatorIds.has('string-literal')).toBe(true)
  })

  it('turns on no mutator and sets no loggers without a preset', () => {
    let prepared = prepareMutators({ extends: [] }, ORIGIN)

    expect(prepared.mutators).toStrictEqual([])
    expect(prepared.settings).toStrictEqual({
      coarseMutants: false,
      templates: true,
      timeouts: false,
      loggers: [],
    })
    expect(prepared.knownMutatorIds.has('string-literal')).toBe(true)
  })

  it('applies the mutators and settings of the configuration over its presets', () => {
    let prepared = prepareMutators(
      {
        mutators: { 'string-literal': 'off', 'acme/zero': 'on' },
        settings: { templates: false, timeouts: true },
        plugins: { acme: ACME },
        extends: ['strict'],
      },
      ORIGIN,
    )

    expect(prepared.settings).toMatchObject({
      coarseMutants: true,
      templates: false,
      timeouts: true,
    })
    expect(listIds(prepared)).not.toContain('string-literal')
    expect(listIds(prepared).at(-1)).toBe('acme/zero')
    expect(prepared.knownMutatorIds.has('acme/zero')).toBe(true)
  })

  it('replaces the loggers of the presets with those of the configuration', () => {
    let prepared = prepareMutators(
      {
        extends: ['recommended', 'acme/logs'],
        settings: { loggers: ['signale'] },
        plugins: { acme: LOGS },
      },
      ORIGIN,
    )

    expect(prepared.settings.loggers).toStrictEqual(['signale'])
  })

  it('keeps the loggers of the presets when the configuration sets none', () => {
    let prepared = prepareMutators(
      { extends: ['recommended', 'acme/logs'], plugins: { acme: LOGS } },
      ORIGIN,
    )

    expect(prepared.settings.loggers).toStrictEqual(['consola'])
  })

  it('names the plugins with the versions they tell, sorted by namespace', () => {
    let { plugins } = prepareMutators(
      {
        plugins: { logs: { ...LOGS, version: '2.0.1' }, acme: ACME },
        extends: [],
      },
      ORIGIN,
    )

    expect(Object.entries(plugins)).toStrictEqual([
      ['acme', null],
      ['logs', '2.0.1'],
    ])
    expect(prepareMutators({ extends: [] }, ORIGIN).plugins).toStrictEqual({})
  })

  it('checks the shape of the plugins', () => {
    expect(() =>
      prepareMutators(
        { plugins: { acme: { presets: {} } as Plugin }, extends: [] },
        ORIGIN,
      ),
    ).toThrow('Plugin "acme" is invalid: "mutators" must be an object.')
  })

  it('reports an unknown preset', () => {
    expect(() => prepareMutators({ extends: ['struct'] }, ORIGIN)).toThrow(
      'Unknown preset "struct". Did you mean "strict"?',
    )
  })

  it.each([
    [
      'sting-literal',
      'Unknown mutator "sting-literal" in mootant.config.ts. Did you mean "string-literal"?',
    ],
    [
      'acme/zero',
      'Unknown mutator "acme/zero" in mootant.config.ts. No plugin is registered as "acme".',
    ],
    [
      './zero',
      'Unknown mutator "./zero" in mootant.config.ts. Only a plugin names its own mutators and presets with "./"; use the full id.',
    ],
  ])('reports the unknown mutator %s', (id, message) => {
    expect(() =>
      prepareMutators({ mutators: { [id]: 'off' }, extends: [] }, ORIGIN),
    ).toThrow(new Error(message))
  })

  it('takes any options of a plugin without a check, whatever its defaults are', () => {
    let meta = { defaultOptions: { round: true }, description: 'Rounds.' }
    let { mutators } = prepareMutators(
      {
        plugins: {
          old: { mutators: { rounding: { create: () => ({}), meta } } },
        },
        mutators: { 'old/rounding': ['on', { round: 'up', scale: 2 }] },
        extends: [],
      },
      ORIGIN,
    )

    expect(mutators[0]!.options).toStrictEqual({ round: 'up', scale: 2 })
  })

  it('checks the final options of a mutator once under each namespace', () => {
    let { mutators } = prepareMutators(
      {
        mutators: { 'money/rounding': ['on', { round: false }] },
        extends: ['money/recommended', 'cash/recommended'],
        plugins: { money: ROUNDING, cash: ROUNDING },
      },
      ORIGIN,
    )

    expect(mutators.map(({ options, id }) => [id, options])).toStrictEqual([
      ['cash/rounding', { round: true }],
      ['money/rounding', { round: false }],
    ])
    expect(checkRound.mock.calls).toStrictEqual([
      [{ round: true }],
      [{ round: false }],
    ])
  })

  it.each<[MutatorSetting, object[]]>([
    ['off', []],
    ['on', [{ round: true }]],
    [['on', { round: false }], [{ round: false }]],
  ])(
    'does not check the options of a preset that the setting %j replaces',
    (setting, checked) => {
      prepareMutators(
        {
          mutators: { 'cash/rounding': setting },
          plugins: { cash: ROUNDING },
          extends: ['cash/typo'],
        },
        ORIGIN,
      )

      expect(checkRound.mock.calls.flat()).toStrictEqual(checked)
    },
  )

  it.each<[string, Parameters<typeof prepareMutators>[0], string]>([
    [
      'an unknown option',
      { mutators: { 'money/rounding': ['on', { rounds: true }] }, extends: [] },
      'mootant.config.ts: the options of "money/rounding" are invalid: "rounds" is not an option, use "round"',
    ],
    [
      'an option of the wrong type',
      {
        mutators: { 'money/rounding': ['on', { round: 'false' }] },
        extends: ['money/recommended', 'cash/recommended'],
      },
      'mootant.config.ts: the options of "money/rounding" are invalid: "round" is not true or false',
    ],
    [
      'no options where the defaults lack a needed one',
      { mutators: { 'bare/rounding': 'on' }, extends: [] },
      'mootant.config.ts: the options of "bare/rounding" are invalid: "round" is not true or false',
    ],
    [
      'the options of a preset',
      { extends: ['money/recommended', 'cash/typo'] },
      'preset "cash/typo": the options of "cash/rounding" are invalid: "rounds" is not an option, use "round"',
    ],
    [
      'the options of a preset that another one extends',
      { extends: ['cash/nested'] },
      'preset "cash/typo": the options of "cash/rounding" are invalid: "rounds" is not an option, use "round"',
    ],
  ])('names the source of %s', (_title, config, problem) => {
    expect(() =>
      prepareMutators(
        {
          plugins: { bare: NO_DEFAULTS, money: ROUNDING, cash: ROUNDING },
          ...config,
        },
        ORIGIN,
      ),
    ).toThrow(new Error(`Invalid configuration in ${problem}`))
  })
})
