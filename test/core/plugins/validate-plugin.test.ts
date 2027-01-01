import { describe, expect, it } from 'vitest'

import { validatePlugin } from '../../../core/plugins/validate-plugin'

/**
 * Mutator with the shape the checks accept.
 */
const MUTATOR = {
  meta: { description: 'Swaps a thing.' },
  create: () => ({}),
}

describe('validatePlugin', () => {
  it.each([
    { mutators: {} },
    { mutators: { swap: MUTATOR } },
    {
      mutators: {
        swap: {
          ...MUTATOR,
          meta: { url: 'https://example.com/mutators/swap', description: 'x' },
        },
        flip: {
          ...MUTATOR,
          meta: { url: 'HTTP://example.com/flip#rules', description: 'x' },
        },
      },
    },
    {
      mutators: {
        swap: {
          ...MUTATOR,
          meta: {
            defaultOptions: { deep: false },
            description: 'Swaps a thing.',
            validateOptions: () => null,
            countsForSolitary: false,
          },
        },
      },
    },
    {
      presets: {
        all: {
          mutators: {
            'string-literal': ['on', { caseTests: true }],
            'acme/swap': ['on', { deep: true }],
          },
          settings: { timeouts: true },
          description: 'Everything.',
          extends: ['recommended'],
        },
      },
      mutators: { swap: MUTATOR },
    },
    {
      presets: { bare: { description: 'Nothing.', mutators: {} } },
      mutators: {},
    },
    {
      skipRules: {
        'unknown-receiver': { category: 'noise', heuristic: true },
        'shared-swap': { category: 'duplicate', heuristic: false },
        'same-unit': { category: 'equivalent', heuristic: false },
        'frozen-date': { category: 'invalid', heuristic: true },
      },
      mutators: { swap: MUTATOR },
    },
    { mutators: { swap: MUTATOR }, skipRules: {} },
    { mutators: { swap: MUTATOR }, version: '2.0.1' },
  ])('accepts %o', plugin => {
    expect(validatePlugin(plugin, 'acme')).toBe(plugin)
  })

  it.each<[unknown, string]>([
    [null, 'it must be an object'],
    [{}, '"mutators" must be an object'],
    [{ mutators: { swap: 1 } }, 'mutator "swap" must be an object'],
    [
      { mutators: { swap: { meta: MUTATOR.meta } } },
      'mutator "swap" has no create function',
    ],
    [
      { mutators: { swap: { create: MUTATOR.create, meta: {} } } },
      'mutator "swap" has no meta.description',
    ],
    [
      { mutators: { swap: { create: MUTATOR.create } } },
      'mutator "swap" has no meta.description',
    ],
    [
      {
        mutators: {
          swap: { ...MUTATOR, meta: { defaultOptions: 1, description: 'x' } },
        },
      },
      'mutator "swap" has meta.defaultOptions that is not an object',
    ],
    ...[null, true, { round: 'boolean' }].map(
      (validateOptions): [unknown, string] => [
        {
          mutators: {
            swap: { ...MUTATOR, meta: { description: 'x', validateOptions } },
          },
        },
        'mutator "swap" has meta.validateOptions that is not a function',
      ],
    ),
    [
      {
        mutators: {
          swap: {
            ...MUTATOR,
            meta: { countsForSolitary: 'no', description: 'x' },
          },
        },
      },
      'mutator "swap" has meta.countsForSolitary that is not true or false',
    ],
    ...[
      '',
      'example.com/mutators/swap',
      '//example.com/mutators/swap',
      '/mutators/swap',
      'javascript:alert(1)',
      'ftp://example.com/swap',
      'https://',
      'https:/example.com/swap',
      'https:example.com/swap',
      ' https://example.com/swap',
      'https://example.com/swap ',
      'https://example.com/mutators swap',
      'https://[::1/swap',
      'https:///example.com/swap',
      'https://\\example.com/swap',
      'https://example.com\\swap',
    ].map((url): [unknown, string] => [
      { mutators: { swap: { ...MUTATOR, meta: { description: 'x', url } } } },
      'mutator "swap" has meta.url that is not an http or https address',
    ]),
    ...[null, 1, new URL('https://example.com/swap')].map(
      (url): [unknown, string] => [
        { mutators: { swap: { ...MUTATOR, meta: { description: 'x', url } } } },
        'mutator "swap" has meta.url that is not a string',
      ],
    ),
    [{ mutators: {}, version: 2 }, '"version" must be a string'],
    [{ skipRules: [], mutators: {} }, '"skipRules" must be an object'],
    [
      { skipRules: { 'unknown-receiver': 1 }, mutators: {} },
      'skip rule "unknown-receiver" must be an object',
    ],
    [
      { skipRules: { 'unknown-receiver': { heuristic: true } }, mutators: {} },
      'skip rule "unknown-receiver" has an invalid category: use "equivalent", "noise", "timeout", "owned", "subsumed", "duplicate" or "invalid"',
    ],
    [
      {
        skipRules: {
          'unknown-receiver': { category: 'constructor', heuristic: true },
        },
        mutators: {},
      },
      'skip rule "unknown-receiver" has an invalid category: use "equivalent", "noise", "timeout", "owned", "subsumed", "duplicate" or "invalid"',
    ],
    [
      {
        skipRules: { 'unknown-receiver': { category: 'noise' } },
        mutators: {},
      },
      'skip rule "unknown-receiver" has heuristic that is not true or false',
    ],
    [{ mutators: {}, presets: [] }, '"presets" must be an object'],
    [{ presets: { all: 1 }, mutators: {} }, 'preset "all" must be an object'],
    [
      { presets: { all: { mutators: {} } }, mutators: {} },
      'preset "all" has no description',
    ],
    [
      { presets: { all: { description: 'x' } }, mutators: {} },
      'preset "all" has "mutators" that is not an object',
    ],
    [
      {
        presets: {
          all: { mutators: { 'acme/swap': 'yes' }, description: 'x' },
        },
        mutators: {},
      },
      'preset "all" has an invalid setting for "acme/swap": use "on", "off" or ["on", options]',
    ],
    [
      {
        presets: {
          all: {
            mutators: { 'string-literal': ['on', { caseTest: true }] },
            description: 'x',
          },
        },
        mutators: {},
      },
      'preset "all" has invalid options for "string-literal": "caseTest" is not an option (did you mean "caseTests"?)',
    ],
    [
      {
        presets: { all: { extends: 'strict', description: 'x', mutators: {} } },
        mutators: {},
      },
      'preset "all" has "extends" that is not a list of preset ids',
    ],
    [
      {
        presets: { all: { description: 'x', mutators: {}, extends: [1] } },
        mutators: {},
      },
      'preset "all" has "extends" that is not a list of preset ids',
    ],
    [
      {
        presets: {
          all: { settings: { timeouts: 1 }, description: 'x', mutators: {} },
        },
        mutators: {},
      },
      'preset "all" has invalid settings: "timeouts" is not true or false',
    ],
  ])('rejects %o', (plugin, problem) => {
    expect(() => validatePlugin(plugin, 'acme')).toThrow(
      `Plugin "acme" is invalid: ${problem}.`,
    )
  })
})
