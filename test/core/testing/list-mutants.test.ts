import { describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { ListedMutant } from '../../../types/testing/listed-mutant'
import type { SkipCategory } from '../../../types/mutant/skip-category'
import type { ListedFocus } from '../../../types/testing/listed-focus'
import type { ListedSkip } from '../../../types/testing/listed-skip'
import type { Plugin } from '../../../types/config/plugin'

import expectedStrictSkipped from '../../fixtures/list/expected-skipped-strict.json'
import expectedStrictReport from '../../fixtures/list/expected-mutants-strict.json'
import { loadSvelteCompiler } from '../../../core/parser/load-svelte-compiler'
import { loadVueCompiler } from '../../../core/parser/load-vue-compiler'
import expectedSkipped from '../../fixtures/list/expected-skipped.json'
import expectedReport from '../../fixtures/list/expected-mutants.json'
import { listMutants } from '../../../core/testing/list-mutants'

vi.mock(
  import('../../../core/parser/load-vue-compiler'),
  async importOriginal => {
    let original = await importOriginal()
    return { loadVueCompiler: vi.fn(original.loadVueCompiler) }
  },
)

vi.mock(
  import('../../../core/parser/load-svelte-compiler'),
  async importOriginal => {
    let original = await importOriginal()
    return { loadSvelteCompiler: vi.fn(original.loadSvelteCompiler) }
  },
)

/**
 * Mutant of a golden report of `mootant list --json --verbose`.
 */
type GoldenMutant = (typeof expectedReport.mutants)[number]

/**
 * Skipped candidate of a golden report of `mootant list --skipped`.
 */
type GoldenSkip = (typeof expectedSkipped.skipped)[number]

/**
 * Plugin with a mutator that turns every expression statement into a `break`,
 * which parses alone but not in its function.
 */
const JUMP: Plugin = {
  mutators: {
    jump: {
      create: () => ({
        ExpressionStatement: node => [{ text: 'break', node }],
      }),
      meta: { description: 'Breaks out of nothing.' },
    },
  },
}

/**
 * Plugin with a mutator that turns the number 1 into a Svelte rune call, which
 * parses but cannot sit in a branch of the switched component.
 */
const RUNE: Plugin = {
  mutators: {
    rune: {
      create: () => ({
        Literal: node =>
          node.value === 1 ? [{ text: '$state(0)', node }] : [],
      }),
      meta: { description: 'Makes state.' },
    },
  },
}

/**
 * Golden reports of the list fixture, by preset.
 */
let reports = [
  { skipped: expectedSkipped.skipped, report: expectedReport },
  { skipped: expectedStrictSkipped.skipped, report: expectedStrictReport },
]

/**
 * Builds the entry a listing gives for a skipped candidate of a golden report.
 *
 * @param skip - Skipped candidate of the report.
 * @returns The candidate without offsets.
 */
function toListedSkip(skip: GoldenSkip): ListedSkip {
  let { focus, by } = skip
  return {
    by:
      by ?
        { mutator: by.mutator, column: by.column, line: by.line, id: by.id }
      : null,
    ...(focus && { focus: toListedFocus(focus) }),
    category: skip.category as SkipCategory,
    replacement: skip.replacement,
    heuristic: skip.heuristic,
    original: skip.original,
    mutator: skip.mutator,
    column: skip.column,
    reason: skip.reason,
    line: skip.line,
    rule: skip.rule,
  }
}

/**
 * Builds the entry a listing gives for a mutant of a golden report.
 *
 * @param mutant - Mutant of the report.
 * @param code - Text of the file of the mutant.
 * @returns The mutant without offsets and display lines.
 */
function toListedMutant(mutant: GoldenMutant, code: string): ListedMutant {
  let { replacement, start, focus, end } = mutant
  return {
    ...(focus && { focus: toListedFocus(focus) }),
    code: `${code.slice(0, start)}${replacement}${code.slice(end)}`,
    original: mutant.original,
    mutator: mutant.mutator,
    column: mutant.column,
    line: mutant.line,
    id: mutant.id,
    replacement,
  }
}

/**
 * Builds the focus a listing gives for the focus of a golden report.
 *
 * @param focus - Focus of a mutant or skipped candidate of the report.
 * @returns The focus without offsets.
 */
function toListedFocus(focus: ListedFocus): ListedFocus {
  return {
    replacement: focus.replacement,
    original: focus.original,
    column: focus.column,
    line: focus.line,
  }
}

describe('listMutants', () => {
  it('lists the mutants of a snippet', async () => {
    await expect(
      listMutants({ mutators: { 'string-literal': 'on' }, code: "f('a')" }),
    ).resolves.toStrictEqual({
      mutants: [
        {
          mutator: 'string-literal',
          // spell-checker: disable-next-line
          id: 'ky0x7010wnfn',
          replacement: "''",
          original: "'a'",
          code: "f('')",
          column: 3,
          line: 1,
        },
      ],
      diagnostics: [],
      ignored: [],
    })
  })

  it('mutates the messages of logger calls without a preset', async () => {
    let code = "console.log('saved')"

    await expect(
      listMutants({ mutators: { 'string-literal': 'on' }, code }),
    ).resolves.toMatchObject({ mutants: [{ original: "'saved'" }] })
    await expect(
      listMutants({ extends: ['recommended'], code }),
    ).resolves.toMatchObject({ mutants: [] })
  })

  it('reads templates with the compiler that the working directory resolves', async () => {
    vi.mocked(loadVueCompiler).mockClear()

    await expect(
      listMutants({
        mutators: { 'arithmetic-operator': 'on' },
        code: '<template>{{ a + 1 }}</template>',
        filename: 'src/App.vue',
      }),
    ).resolves.toStrictEqual({
      mutants: [
        {
          code: '<template>{{ a - 1 }}</template>',
          mutator: 'arithmetic-operator',
          replacement: 'a - 1',
          id: '7hg9qcv43e41',
          original: 'a + 1',
          column: 14,
          line: 1,
        },
      ],
      diagnostics: [],
      ignored: [],
    })
    expect(vi.mocked(loadVueCompiler).mock.calls).toStrictEqual([
      [process.cwd()],
    ])
  })

  it.each([
    [true, ['template-skipped']],
    [false, []],
  ])(
    'with templates %s, passes on the warnings about a compiler that cannot be loaded',
    async (templates, codes) => {
      vi.mocked(loadVueCompiler).mockResolvedValueOnce(null)
      let result = await listMutants({
        code: '<script>let a = 1</script>\n<template>{{ b + 1 }}</template>',
        mutators: { 'number-literal': 'on' },
        settings: { templates },
        filename: 'App.vue',
      })

      expect(
        result.diagnostics.map(diagnostic => diagnostic.code),
      ).toStrictEqual(codes)
      expect(result.mutants.map(mutant => mutant.original)).toStrictEqual(['1'])
    },
  )

  it.each([
    ['./', './'],
    ['the working directory', `${process.cwd()}${path.sep}`],
  ])(
    'gives the ids of mootant list to a path that starts with %s',
    async (_title, prefix) => {
      let [file] = expectedReport.files.map(listed => listed.file)
      let code = await readFile(file!, 'utf8')
      let { mutants } = await listMutants({
        extends: [expectedReport.preset],
        filename: `${prefix}${file}`,
        code,
      })

      expect(mutants.map(mutant => mutant.id)).toStrictEqual(
        expectedReport.mutants
          .filter(mutant => mutant.file === file && mutant.status === 'Pending')
          .map(mutant => mutant.id),
      )
    },
  )

  it('rejects options without mutators and presets', async () => {
    await expect(listMutants({ code: '' })).rejects.toThrow(
      'Invalid configuration in the options of listMutants: no mutator is on without "mutators" or "extends".',
    )
  })

  it('lists nothing when the options turn every mutator off', async () => {
    await expect(
      listMutants({
        mutators: { 'acme/jump': 'off' },
        plugins: { acme: JUMP },
        code: 'a()',
        extends: [],
      }),
    ).resolves.toStrictEqual({ diagnostics: [], mutants: [], ignored: [] })
  })

  it.each([true, false])(
    'with templates %s, rejects a mutant that the Svelte compiler rejects in the switched component',
    async templates => {
      vi.mocked(loadSvelteCompiler).mockClear()

      await expect(
        listMutants({
          code: '<script>let n = 1</script>',
          mutators: { 'acme/rune': 'on' },
          filename: 'src/App.svelte',
          plugins: { acme: RUNE },
          settings: { templates },
        }),
      ).rejects.toThrow(
        'Cannot host the mutants of src/App.svelte:\n1:17: acme/rune replaces "1" with "($state(0))". Svelte does not compile the switched file: `$state(...)` can only be used',
      )
      expect(vi.mocked(loadSvelteCompiler).mock.calls).toStrictEqual([
        [process.cwd()],
      ])
    },
  )

  it('rejects a mutant that mootant run cannot host', async () => {
    await expect(
      listMutants({
        code: 'function f() {\n  a()\n}\n',
        mutators: { 'acme/jump': 'on' },
        plugins: { acme: JUMP },
      }),
    ).rejects.toThrow(
      'Cannot host the mutants of example.ts:\n2:3: acme/jump replaces "a()" with "break". The switched file does not parse: Illegal break statement',
    )
  })

  describe.each(reports)(
    'with the $report.preset preset',
    ({ skipped, report }) => {
      it.each(report.files.map(listed => listed.file))(
        'lists %s as mootant list does',
        async file => {
          let code = await readFile(file, 'utf8')
          let mutants = report.mutants.filter(mutant => mutant.file === file)

          await expect(
            listMutants({
              extends: [report.preset],
              filename: file,
              skipped: true,
              code,
            }),
          ).resolves.toStrictEqual({
            diagnostics: report.diagnostics
              .filter(diagnostic => diagnostic.file === file)
              .map(({ code: kind, severity, message, column, line }) => ({
                code: kind,
                severity,
                message,
                column,
                line,
              })),
            ignored: mutants
              .filter(mutant => mutant.status === 'Ignored')
              .map(mutant => ({
                ...toListedMutant(mutant, code),
                reason: mutant.reason,
              })),
            mutants: mutants
              .filter(mutant => mutant.status === 'Pending')
              .map(mutant => toListedMutant(mutant, code)),
            skipped: skipped
              .filter(candidate => candidate.file === file)
              .map(toListedSkip),
          })
        },
      )
    },
  )
})
