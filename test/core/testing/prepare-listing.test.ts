import { describe, expect, it } from 'vitest'
import path from 'node:path'

import type { ListMutantsOptions } from '../../../types/testing/list-mutants-options'
import type { Plugin } from '../../../types/config/plugin'

import { prepareListing } from '../../../core/testing/prepare-listing'

/**
 * Plugin with one mutator that changes nothing and one preset that turns it on.
 */
const ACME: Plugin = {
  presets: {
    all: { mutators: { 'acme/zero': 'on' }, description: 'Everything.' },
  },
  mutators: { zero: { meta: { description: 'Zero.' }, create: () => ({}) } },
}

describe('prepareListing', () => {
  it('lists example.ts with only the mutators the options turn on', () => {
    let listing = prepareListing({
      mutators: { 'string-literal': 'on' },
      code: 'let a = 1',
    })

    expect(listing).toMatchObject({
      settings: {
        coarseMutants: false,
        templates: true,
        timeouts: false,
        loggers: [],
      },
      filename: 'example.ts',
      code: 'let a = 1',
      skipped: false,
    })
    expect(listing.mutators.map(active => active.id)).toStrictEqual([
      'string-literal',
    ])
    expect(listing.knownMutatorIds.has('number-literal')).toBe(true)
  })

  it.each([
    ['src/a.ts', 'src/a.ts'],
    ['./src/a.ts', './src/a.ts'],
    ['src/b/../a.ts', 'src/b/../a.ts'],
    ['the absolute path', path.join(process.cwd(), 'src', 'a.ts')],
  ])('names %s as mootant list prints its path', (_title, filename) => {
    let listing = prepareListing({ mutators: {}, code: '', filename })

    expect(listing.filename).toBe('src/a.ts')
  })

  it('resolves the presets and plugins of the options', () => {
    let listing = prepareListing({
      mutators: { 'string-literal': 'off' },
      extends: ['strict', 'acme/all'],
      settings: { timeouts: true },
      plugins: { acme: ACME },
      filename: 'App.vue',
      skipped: true,
      code: '',
    })
    let ids = listing.mutators.map(active => active.id)

    expect(listing).toMatchObject({
      settings: { coarseMutants: true, timeouts: true },
      filename: 'App.vue',
      skipped: true,
    })
    expect(ids).not.toContain('string-literal')
    expect(ids.at(-1)).toBe('acme/zero')
  })

  it.each([
    { mutators: { 'acme/zero': 'off' }, plugins: { acme: ACME }, code: '' },
    { extends: [], code: '' },
  ])(
    'prepares no mutator for the options %j, which turn every one off',
    options => {
      expect(
        prepareListing(options as ListMutantsOptions).mutators,
      ).toStrictEqual([])
    },
  )

  it.each([
    [null, 'they must be an object'],
    [
      { mutator: {}, code: '' },
      '"mutator" is not an option (did you mean "mutators"?)',
    ],
    [{ source: '', code: '' }, '"source" is not an option'],
    [{ code: 1 }, '"code" must be a string'],
    [{ filename: 1, code: '' }, '"filename" must be a string'],
    [
      { filename: 'types.d.ts', code: '' },
      '"filename" names a declaration file, which has nothing to mutate',
    ],
    [
      { filename: 'notes.md', code: '' },
      '"filename" must end with the extension of a JavaScript or TypeScript file or of a Vue, Svelte or Astro component',
    ],
    [{ skipped: 'yes', code: '' }, '"skipped" must be true or false'],
    [{ extends: 'strict', code: '' }, '"extends" must be a list of preset ids'],
    [
      { mutators: { 'string-literal': true }, code: '' },
      'the setting of "string-literal" must be "on", "off" or ["on", options]',
    ],
    [
      { settings: { timeout: true }, code: '' },
      '"settings" are invalid: "timeout" is not a setting (did you mean "timeouts"?)',
    ],
    [
      { plugins: { acme: [] }, code: '' },
      'plugin "acme" must be a plugin object',
    ],
    [
      { plugins: { acme: ACME }, code: '' },
      'no mutator is on without "mutators" or "extends". Turn one on in "mutators", or extend a preset in "extends"',
    ],
  ])('rejects the options %j', (options, problem) => {
    expect(() => prepareListing(options as ListMutantsOptions)).toThrow(
      `Invalid configuration in the options of listMutants: ${problem}.`,
    )
  })

  it.each([
    [
      { mutators: { 'sting-literal': 'on' }, code: '' },
      'Unknown mutator "sting-literal" in the options of listMutants. Did you mean "string-literal"?',
    ],
    [
      { extends: ['struct'], code: '' },
      'Unknown preset "struct". Did you mean "strict"?',
    ],
    [
      { plugins: { acme: { presets: {} } }, code: '' },
      'Plugin "acme" is invalid: "mutators" must be an object.',
    ],
  ])('rejects the plugins, presets and mutators of %j', (options, message) => {
    expect(() => prepareListing(options as ListMutantsOptions)).toThrow(message)
  })
})
