import { describe, expect, it, vi } from 'vitest'

import type { Plugin } from '../../../types/config/plugin'

import { prepareMutators } from '../../../core/config/prepare-mutators'
import { getConfigHash } from '../../../core/config/get-config-hash'
import { createDigest } from '../../../core/cache/create-digest'

/**
 * Configuration of a run, as `prepareMutators` takes it.
 */
type MutatorConfig = Parameters<typeof prepareMutators>[0]

/**
 * Map of a class of its own, which may hold more than its entries.
 */
class Registry extends Map<string, string> {}

/**
 * Copies a value of plain JSON with the keys of every object in reverse order.
 *
 * @param value - Value to copy.
 * @returns Copy that differs only in the order of keys.
 */
function reverseKeys<Value>(value: Value): Value {
  if (typeof value !== 'object' || value === null) {
    return value
  }
  return (
    Array.isArray(value) ?
      value.map((item: unknown) => reverseKeys(item))
    : Object.fromEntries(
        Object.entries(value)
          .toReversed()
          .map(([key, item]) => [key, reverseKeys<unknown>(item)]),
      )) as Value
}

/**
 * Creates a plugin of two mutators, one of which has a default option.
 *
 * @param version - Text of its `version`; none when omitted.
 * @returns Plugin without presets.
 */
function createPlugin(version?: string): Plugin {
  return {
    mutators: {
      zero: {
        meta: { defaultOptions: { deep: false }, description: 'Zero.' },
        create: () => ({}),
      },
      one: { meta: { description: 'One.' }, create: () => ({}) },
    },
    ...(version !== undefined && { version }),
  }
}

/**
 * Creates an array that holds one array twice, which holds another one twice,
 * and so on, so a walk of every path through it takes `2 ** levels` steps.
 *
 * @param levels - Number of the arrays.
 * @returns The outermost array.
 */
function createDoubled(levels: number): unknown {
  let value: unknown = {}
  for (let level = 0; level < levels; level += 1) {
    value = [value, value]
  }
  return value
}

/**
 * Hashes a configuration that extends `recommended` unless it says otherwise.
 *
 * @param config - Plugins, mutators, settings and presets of the configuration.
 * @returns Hash of the configuration.
 */
function hash(config: Partial<MutatorConfig> = {}): string {
  return getConfigHash(
    prepareMutators({ extends: ['recommended'], ...config }, 'the test'),
  )
}

/**
 * Hashes a configuration that gives an option of a plugin mutator a value.
 *
 * @param value - What the option `value` of `acme/zero` holds.
 * @returns Hash of the configuration.
 */
function hashOption(value: unknown): string {
  return hash({
    mutators: { 'acme/zero': ['on', { value }] },
    plugins: { acme: createPlugin() },
  })
}

/**
 * Creates an array that holds itself.
 *
 * @returns The array.
 */
function createCycle(): unknown[] {
  let cycle: unknown[] = []
  cycle.push(cycle)
  return cycle
}

/**
 * Creates a global regular expression in the middle of a search.
 *
 * @param lastIndex - Where its next search starts.
 * @returns The regular expression `/a/gu`.
 */
function createSearch(lastIndex: number): RegExp {
  return Object.assign(/a/gu, { lastIndex })
}

/**
 * Lists the different texts of a list.
 *
 * @param texts - Texts, some of which may repeat.
 * @returns Each text once, where it comes first.
 */
function listUnique(texts: readonly string[]): string[] {
  return [...new Set(texts)]
}

describe('getConfigHash', () => {
  it('gives a SHA-256 that is the same for the same configuration', () => {
    expect(hash()).toMatch(/^[\da-f]{64}$/u)
    expect(hash()).toBe(hash())
  })

  it('does not depend on the order of mutators, options, settings and plugins', () => {
    let plugins = { acme: createPlugin('1.0.0'), zeta: createPlugin() }
    let config: Partial<MutatorConfig> = {
      mutators: {
        'regex-pattern': ['on', { classMembers: true, quantifiers: true }],
        'acme/zero': ['on', { nested: { b: [{ c: 2, d: 3 }], a: 1 } }],
        'zeta/one': 'on',
      },
      settings: { coarseMutants: true, timeouts: true },
    }
    let reversed = reverseKeys(config)

    expect(JSON.stringify(reversed)).toBe(
      '{"settings":{"timeouts":true,"coarseMutants":true},"mutators":{"zeta/one":"on","acme/zero":["on",{"nested":{"a":1,"b":[{"d":3,"c":2}]}}],"regex-pattern":["on",{"quantifiers":true,"classMembers":true}]}}',
    )
    expect(
      hash({
        ...reversed,
        plugins: Object.fromEntries(Object.entries(plugins).toReversed()),
      }),
    ).toBe(hash({ ...config, plugins }))
  })

  it('does not depend on the order of the loggers and on repeated ones', () => {
    expect(hash({ settings: { loggers: ['log', 'audit', 'log'] } })).toBe(
      hash({ settings: { loggers: ['audit', 'log'] } }),
    )
  })

  it('does not change with an option or a setting equal to the default', () => {
    let plugins = { acme: createPlugin() }

    expect(
      hash({
        mutators: {
          'logical-operator': ['on', { nullishSwap: 'distinguishing' }],
          'number-literal': ['on', { caseTests: false }],
          'string-literal': 'on',
        },
        settings: { templates: true, timeouts: false },
      }),
    ).toBe(hash())
    expect(
      hash({ mutators: { 'acme/zero': ['on', { deep: false }] }, plugins }),
    ).toBe(hash({ mutators: { 'acme/zero': 'on' }, plugins }))
  })

  it('does not depend on how the configuration gets the same mutators', () => {
    expect(hash({ extends: ['recommended', 'strict'] })).toBe(
      hash({ extends: ['strict'] }),
    )
    expect(hash({ plugins: { acme: createPlugin('1.0.0') } })).toBe(hash())
  })

  it.each<[string, Partial<MutatorConfig>]>([
    ['a mutator turned off', { mutators: { 'string-literal': 'off' } }],
    [
      'another option',
      { mutators: { 'string-literal': ['on', { caseTests: true }] } },
    ],
    [
      'the same option of another mutator',
      { mutators: { 'number-literal': ['on', { caseTests: true }] } },
    ],
    ['coarse mutants', { settings: { coarseMutants: true } }],
    ['no templates', { settings: { templates: false } }],
    ['timeouts', { settings: { timeouts: true } }],
    ['other loggers', { settings: { loggers: ['console'] } }],
    ['another preset', { extends: ['strict'] }],
  ])('changes with %s', (_title, config) => {
    expect(hash(config)).not.toBe(hash())
  })

  it('changes with the version of a plugin whose mutator is on', () => {
    let hashes = [undefined, '1.0.0', '1.0.1'].map(version =>
      hash({
        plugins: { other: createPlugin('3.0.0'), acme: createPlugin(version) },
        mutators: { 'acme/zero': 'on' },
      }),
    )

    expect(hashes).toStrictEqual(listUnique(hashes))
  })

  it('gives a built-in mutator no version of a plugin with its name as namespace', () => {
    let plugins = { 'string-literal': createPlugin('1.0.0') }

    expect(hash({ plugins })).toBe(hash())
  })

  it('tells apart the values that an option of a plugin may hold', () => {
    let date = new Date(0)
    let values = [
      undefined,
      null,
      'null',
      '',
      true,
      'true',
      0,
      -0,
      1,
      '1',
      1n,
      Number.NaN,
      Infinity,
      [],
      [[]],
      ['a'],
      ['b', 'a'],
      ['a', 'b'],
      ['array', 'a'],
      createDigest(['array']),
      {},
      { a: undefined },
      { a: 'b' },
      { a: 'c' },
      /a/u,
      /a/iu,
      /b/u,
      /a/gu,
      createSearch(1),
      '/a/u',
      date,
      new Date(1),
      date.toISOString(),
      new Map(),
      new Map([['a', 'b']]),
      new Map([['a', 'c']]),
      new Map([[{ a: 1 }, 'c']]),
      new Set(),
      new Set(['a']),
      new Set(['a', 'b']),
      new Set(['b', 'a']),
      new Set([/a/u]),
      new Set([/b/u]),
    ]
    let hashes = values.map(value => hashOption(value))

    expect(hashes).toStrictEqual(listUnique(hashes))
  })

  it.each([
    ['a missing value', () => undefined],
    ['a big integer', () => 1n],
    ['a number that is no number', () => Number.NaN],
    ['a regular expression', () => /a+/giu],
    ['a regular expression in use', () => createSearch(2)],
    ['a date', () => new Date(5)],
    ['a map', () => new Map([['a', { c: /d/u, b: [1] }]])],
    ['a set', () => new Set([['a'], 1n])],
    [
      'an object held twice',
      () => {
        let shared = { a: 1 }
        return [shared, shared]
      },
    ],
  ])('gives %s with the same content the same hash', (_title, create) => {
    expect(hashOption(create())).toBe(hashOption(create()))
  })

  it.each([
    ['a function', () => true],
    ['a symbol', Symbol.iterator],
    ['a proxy', new Proxy({}, {})],
    ['an object of a class', new URL('https://example.com')],
    ['an object of a class that extends a built-in one', new Registry()],
    ['a map with a field', Object.assign(new Map(), { field: 1 })],
    ['a map with `lastIndex`', Object.assign(new Map(), { lastIndex: 1 })],
    ['a set with `lastIndex`', Object.assign(new Set(), { lastIndex: 1 })],
    ['a date with `lastIndex`', Object.assign(new Date(0), { lastIndex: 1 })],
    ['a regular expression with a field', Object.assign(/a/u, { field: 1 })],
    ['an object that holds itself', createCycle()],
    ['a map with a function', new Map([['a', () => true]])],
  ])('never gives %s the same hash', (_title, value) => {
    expect(hashOption(value)).not.toBe(hashOption(value))
  })

  it('gives an object held many times the hash of its copies', () => {
    let shared = { a: 1 }

    expect(hashOption([shared, { b: shared }])).toBe(
      hashOption([{ a: 1 }, { b: { a: 1 } }]),
    )
  })

  it('reads an object once however many times it is held', () => {
    let read = vi.spyOn(Object, 'getOwnPropertyDescriptor')

    let first = hashOption(createDoubled(16))
    let calls = read.mock.calls.length
    read.mockRestore()

    expect(calls).toBeLessThan(1000)
    expect(hashOption(createDoubled(16))).toBe(first)
    expect(hashOption(createDoubled(17))).not.toBe(first)
  })

  it('tells apart functions with the same text that use other values', () => {
    let [first, second] = ['get', 'set'].map(
      prefix => (name: string) => name.startsWith(prefix),
    )

    expect(String(first)).toBe(String(second))
    expect(hashOption(first)).not.toBe(hashOption(second))
  })

  it('reads no getter of an option', () => {
    let getter = vi.fn<() => number>(() => 1)
    let value = Object.defineProperty({}, 'a', {
      enumerable: true,
      get: getter,
    })

    expect(hashOption(value)).not.toBe(hashOption(value))
    expect(getter).not.toHaveBeenCalled()
  })
})
