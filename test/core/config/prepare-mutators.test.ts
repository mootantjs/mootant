import { describe, expect, it } from 'vitest'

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
})
