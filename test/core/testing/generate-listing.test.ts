import { describe, expect, it } from 'vitest'
import * as vue from '@vue/compiler-dom'

import type { ListMutantsOptions } from '../../../types/testing/list-mutants-options'
import type { LoadedCompilers } from '../../../core/parser/load-template-compilers'
import type { Plugin } from '../../../types/config/plugin'

import { generateListing } from '../../../core/testing/generate-listing'
import { prepareListing } from '../../../core/testing/prepare-listing'

/**
 * Compilers of a project without Svelte and Vue, loaded without warnings.
 */
const LOADED: LoadedCompilers = {
  compilers: { svelte: null, vue: null },
  diagnostics: [],
}

/**
 * Warning about a Vue compiler that cannot be loaded.
 */
const VUE_SKIPPED = {
  message:
    'Vue templates are not mutated, because the @vue/compiler-dom package, version 3.5 or later, cannot be loaded. Install it, or set "templates" to false to hide this warning.',
  code: 'template-skipped',
  severity: 'warning',
  column: null,
  line: null,
  file: null,
} as const

/**
 * Plugin with mutators that fail while visiting a node or while preparing the
 * file, and one that returns a broken text.
 */
const ACME: Plugin = {
  mutators: {
    boom: {
      create: () => ({
        Literal: () => {
          throw new Error('Boom')
        },
      }),
      meta: { description: 'Fails.' },
    },
    plus: {
      create: () => ({ Literal: node => [{ text: 'a +', node }] }),
      meta: { description: 'Writes a broken text.' },
    },
    broken: {
      create: () => {
        throw new Error('Broken')
      },
      meta: { description: 'Fails at once.' },
    },
  },
}

/**
 * Lists a snippet with the given options and no template compilers.
 *
 * @param options - Options of the listing.
 * @returns Mutants, skipped candidates and warnings of the snippet.
 */
function listSnippet(
  options: ListMutantsOptions,
): ReturnType<typeof generateListing> {
  return generateListing(prepareListing(options), LOADED)
}

describe('generateListing', () => {
  it('returns the mutants, skipped candidates and warnings of the snippet', () => {
    // spell-checker: disable-next-line
    let code = '// mootant-ignore-next-line strng-literal\nlet a = 1'
    let result = listSnippet({
      mutators: { 'number-literal': 'on' },
      skipped: true,
      code,
    })

    expect(result).toMatchObject({
      file: 'example.ts',
      source: code,
      parsed: true,
    })
    expect(result.mutants.map(mutant => mutant.replacement)).toStrictEqual([
      '2',
    ])
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual(
      ['unknown-mutator'],
    )
  })

  it.each([
    {
      message: '1:11: Expected `,` or `)` but found `EOF`',
      mutator: 'number-literal',
      name: 'does not parse',
      code: 'let a = (1',
    },
    {
      message: '1:9: Mutator "acme/boom" failed on Literal: Boom',
      name: 'a mutator fails on',
      mutator: 'acme/boom',
      code: 'let a = 1',
    },
    {
      message:
        '1:9: Mutator "acme/plus" returned a text that does not parse as an expression inside parentheses in place of its node.',
      name: 'a plugin mutator returns a broken text for',
      mutator: 'acme/plus',
      code: 'let a = 1',
    },
  ])('rejects a snippet that $name', ({ mutator, message, code }) => {
    expect(() =>
      listSnippet({
        mutators: { [mutator]: 'on' },
        plugins: { acme: ACME },
        code,
      }),
    ).toThrow(`Cannot list every mutant of example.ts:\n${message}`)
  })

  it('rejects with every error on a line of its own, after its position if it has one', () => {
    expect(() =>
      listSnippet({
        mutators: { 'acme/broken': 'on', 'acme/boom': 'on' },
        plugins: { acme: ACME },
        code: 'let a = 1',
      }),
    ).toThrow(
      /^Cannot list every mutant of example\.ts:\nMutator "acme\/broken" failed while preparing the file: Broken\n1:9: Mutator "acme\/boom" failed on Literal: Boom$/u,
    )
  })

  it.each([
    [true, [VUE_SKIPPED]],
    [false, []],
  ])(
    'with templates %s, lists the script of a component whose compiler cannot be loaded',
    (templates, diagnostics) => {
      let listing = prepareListing({
        mutators: { 'number-literal': 'on' },
        code: '<script>let a = 1</script>',
        settings: { templates },
        filename: 'App.vue',
      })
      let result = generateListing(listing, {
        ...LOADED,
        diagnostics: [VUE_SKIPPED],
      })

      expect(result.mutants).toHaveLength(1)
      expect(result.diagnostics).toStrictEqual(diagnostics)
    },
  )

  it('lists a component whose template does not parse with a warning', () => {
    let listing = prepareListing({
      code: '<template>{{ a + 1 }} {{ b + }}</template>',
      mutators: { 'arithmetic-operator': 'on' },
      filename: 'App.vue',
    })
    let result = generateListing(listing, {
      compilers: { svelte: null, vue },
      diagnostics: [],
    })

    expect(result.mutants).toStrictEqual([])
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual(
      ['template-skipped'],
    )
  })
})
