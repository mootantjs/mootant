import { describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { MutatorSetting } from '../../../types/mutator/mutator-setting'
import type { ListedMutant } from '../../../types/testing/listed-mutant'
import type { SkipCategory } from '../../../types/mutant/skip-category'
import type { ListedFocus } from '../../../types/testing/listed-focus'
import type { ListedSkip } from '../../../types/testing/listed-skip'
import type { Mutator } from '../../../types/mutator/mutator'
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
 * Plugin with a mutator that empties the dependency array of a hook call, the
 * way array-element empties an array of one element.
 */
const HOOKS: Plugin = {
  mutators: {
    dependencies: {
      create: () => ({
        CallExpression: node =>
          node.arguments[1]?.type === 'ArrayExpression' ?
            [{ node: node.arguments[1], text: '[]' }]
          : [],
      }),
      meta: { description: 'Empties the dependencies of a hook.' },
    },
  },
}

/**
 * Plugin with a mutator that removes each argument of a call.
 */
const ARGUMENTS: Plugin = {
  mutators: {
    arguments: {
      create: () => ({
        CallExpression: node =>
          node.arguments.map(argument => ({ node: argument, text: '' })),
      }),
      meta: { description: 'Removes an argument.' },
    },
  },
}

/**
 * Plugin with two mutators that remove the middle element of an array of three:
 * one by an empty text for the element, one by the text of the literal without
 * it.
 */
const ELEMENTS: Plugin = {
  mutators: {
    whole: {
      create: context => ({
        ArrayExpression: node =>
          node.elements.length === 3 ?
            [{ text: context.sourceCode.removeListElement(node, 1), node }]
          : [],
      }),
      meta: { description: 'Removes the middle element with its literal.' },
    },
    narrow: {
      create: () => ({
        ArrayExpression: node =>
          node.elements.length === 3 ?
            [{ node: node.elements[1]!, text: '' }]
          : [],
      }),
      meta: { description: 'Removes the middle element.' },
    },
  },
}

/**
 * Plugin with the mutator of `ARGUMENTS` and a preset that names it with `./`,
 * so the preset works under any namespace.
 */
const RELATIVE: Plugin = {
  presets: {
    recommended: {
      mutators: { './arguments': 'on' },
      description: 'Removes arguments.',
    },
  },
  mutators: ARGUMENTS.mutators,
}

/**
 * Plugin with a mutator that empties the dependency array of an effect, a
 * mutant that counts for the solitary rule, and removes the array, a mutant
 * that opts out. It counts `[]` only to exercise the rule: a real mutator of
 * effect dependencies should not, since a test that kills it may pass without
 * the whole call too (see `Replacement.countsForSolitary`).
 */
const EFFECTS: Plugin = {
  mutators: {
    dependencies: {
      create: () => ({
        CallExpression(node) {
          let [, dependencies] = node.arguments
          return dependencies?.type === 'ArrayExpression' ?
              [
                { node: dependencies, text: '[]' },
                { countsForSolitary: false, node: dependencies, text: '' },
              ]
            : []
        },
      }),
      meta: { description: 'Changes the dependencies of an effect.' },
    },
  },
}

/**
 * Plugin with a mutator that empties the array a call ends with, as a change of
 * the whole call whose focus is the array, as a mutator of hook dependencies
 * may do.
 */
const FOCUSED: Plugin = {
  mutators: {
    empty: {
      create: context => ({
        CallExpression(node) {
          let last = node.arguments.at(-1)
          if (last?.type !== 'ArrayExpression') {
            return []
          }
          let focus = { start: last.start, end: last.end, text: '[]' }
          return [
            { text: context.sourceCode.editText(node, [focus]), focus, node },
          ]
        },
      }),
      meta: { description: 'Forgets the dependencies.' },
    },
  },
}

/**
 * Mutator that rounds down in place of `Math.trunc` and, with `round`, of
 * `Math.round`, and checks its options.
 */
let rounding: Mutator<{ round: boolean }> = {
  create: vi.fn<Mutator<{ round: boolean }>['create']>(context => ({
    CallExpression(node) {
      let { sourceCode, options } = context
      let callee = sourceCode.getText(node.callee)
      let rounds = options.round && callee === 'Math.round'
      return rounds || callee === 'Math.trunc' ?
          [
            {
              text: sourceCode.getText(node).replace(callee, 'Math.floor'),
              node,
            },
          ]
        : []
    },
  })),
  meta: {
    validateOptions({ round, ...others }) {
      let unknown = Object.keys(others).at(0)
      if (unknown !== undefined) {
        return `"${unknown}" is not an option, use "round"`
      }
      return typeof round === 'boolean' ? null : '"round" is not true or false'
    },
    defaultOptions: { round: false },
    description: 'Rounds down.',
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
        'Cannot host the mutants of src/App.svelte:\n1:17: acme/rune replaces "1" with "$state(0)". Svelte does not compile the switched file: `$state(...)` can only be used',
      )
      expect(vi.mocked(loadSvelteCompiler).mock.calls).toStrictEqual([
        [process.cwd()],
      ])
    },
  )

  it('skips a text of a plugin mutator that gives the mutated file of a built-in mutant', async () => {
    let { mutants, skipped } = await listMutants({
      mutators: { 'acme/dependencies': 'on', 'array-element': 'on' },
      code: 'useEffect(connect, [roomId])',
      plugins: { acme: HOOKS },
      skipped: true,
    })

    expect(mutants.map(mutant => [mutant.mutator, mutant.code])).toStrictEqual([
      ['array-element', 'useEffect(connect, [])'],
    ])
    expect(skipped).toStrictEqual([
      {
        by: {
          mutator: 'array-element',
          id: mutants[0]!.id,
          column: 21,
          line: 1,
        },
        reason:
          'it produces the same mutated file as the built-in array-element mutant',
        mutator: 'acme/dependencies',
        category: 'duplicate',
        original: '[roomId]',
        replacement: '[]',
        rule: 'duplicate',
        heuristic: false,
        column: 20,
        line: 1,
      },
    ])
  })

  it('turns on a plugin preset that names its mutators with ./ under any namespace', async () => {
    let { mutants } = await listMutants({
      extends: ['renamed/recommended'],
      plugins: { renamed: RELATIVE },
      code: 'save(item)',
    })

    expect(
      mutants.map(mutant => [mutant.mutator, mutant.replacement]),
    ).toStrictEqual([['renamed/arguments', 'save()']])
  })

  it.each<[MutatorSetting, string[]]>([
    ['on', ['Math.trunc(b)']],
    [
      ['on', { round: true }],
      ['Math.round(a)', 'Math.trunc(b)'],
    ],
    [['on', { round: false }], ['Math.trunc(b)']],
  ])(
    'lists the mutants of a plugin mutator that accepts its setting %j',
    async (setting, originals) => {
      let { diagnostics, mutants } = await listMutants({
        plugins: { cash: { mutators: { rounding } } },
        mutators: { 'cash/rounding': setting },
        code: 'Math.round(a) + Math.trunc(b)',
      })

      expect(mutants.map(mutant => mutant.original)).toStrictEqual(originals)
      expect(diagnostics).toStrictEqual([])
    },
  )

  it.each<[MutatorSetting, string]>([
    [['on', { rounds: true }], '"rounds" is not an option, use "round"'],
    [['on', { round: 'false' }], '"round" is not true or false'],
  ])(
    'creates no visitors of a plugin mutator that rejects its setting %j',
    async (setting, problem) => {
      vi.mocked(rounding.create).mockClear()

      await expect(
        listMutants({
          plugins: { cash: { mutators: { rounding } } },
          mutators: { 'cash/rounding': setting },
          code: 'Math.round(a)',
        }),
      ).rejects.toThrow(
        new Error(
          `Invalid configuration in the options of listMutants: the options of "cash/rounding" are invalid: ${problem}`,
        ),
      )
      expect(rounding.create).not.toHaveBeenCalled()
    },
  )

  it('lists the removal of an argument with the argument as its focus', async () => {
    let { mutants } = await listMutants({
      code: 'useEffect(subscribe, [roomId, connect])',
      mutators: { 'acme/arguments': 'on' },
      plugins: { acme: ARGUMENTS },
    })

    expect(mutants.map(({ id, ...mutant }) => mutant)).toStrictEqual([
      {
        focus: { original: 'subscribe', replacement: '', column: 11, line: 1 },
        original: 'useEffect(subscribe, [roomId, connect])',
        replacement: 'useEffect([roomId, connect])',
        code: 'useEffect([roomId, connect])',
        mutator: 'acme/arguments',
        column: 1,
        line: 1,
      },
      {
        focus: {
          original: '[roomId, connect]',
          replacement: '',
          column: 22,
          line: 1,
        },
        original: 'useEffect(subscribe, [roomId, connect])',
        replacement: 'useEffect(subscribe)',
        code: 'useEffect(subscribe)',
        mutator: 'acme/arguments',
        column: 1,
        line: 1,
      },
    ])
  })

  it.each([
    {
      code: '<template>{{ f(a, b) }}</template>',
      expected: ['f(b)', 'f(a)'],
      filename: 'src/App.vue',
    },
    {
      code: '<template><p :title="f(a, b)" /></template>',
      expected: ['f(b)', 'f(a)'],
      filename: 'src/App.vue',
    },
    {
      filename: 'src/App.svelte',
      expected: ['f(b)', 'f(a)'],
      code: '<p>{f(a, b)}</p>',
    },
  ])(
    'removes an argument of a call in the template of $filename',
    async ({ filename, expected, code }) => {
      let { diagnostics, mutants } = await listMutants({
        mutators: { 'acme/arguments': 'on' },
        plugins: { acme: ARGUMENTS },
        filename,
        code,
      })

      expect(diagnostics).toStrictEqual([])
      expect(mutants.map(mutant => mutant.replacement)).toStrictEqual(expected)
      expect(mutants.map(mutant => mutant.focus?.original)).toStrictEqual([
        'a',
        'b',
      ])
    },
  )

  it('lists one mutant for an element removal that TypeScript would join into type arguments', async () => {
    let { skipped, mutants } = await listMutants({
      mutators: {
        'array-element': 'on',
        'acme/narrow': 'on',
        'acme/whole': 'on',
      },
      code: 'x = [a < b, x + 1, c > (d)]',
      plugins: { acme: ELEMENTS },
      filename: 'example.ts',
      skipped: true,
    })

    expect(mutants.map(mutant => [mutant.mutator, mutant.code])).toStrictEqual([
      ['array-element', 'x = [(a < b), c > (d)]'],
      ['array-element', 'x = [x + 1, c > (d)]'],
      ['array-element', 'x = [a < b, x + 1]'],
    ])
    expect(mutants[0]!.focus).toStrictEqual({
      original: 'x + 1',
      replacement: '',
      column: 13,
      line: 1,
    })
    expect(
      skipped!.map(candidate => [candidate.mutator, candidate.rule]),
    ).toStrictEqual([
      ['acme/whole', 'duplicate'],
      ['acme/narrow', 'duplicate'],
    ])
  })

  it('removes an argument of a call of a name that a block of a Svelte template declares', async () => {
    let { diagnostics, skipped, mutants } = await listMutants({
      code: [
        '<script>let a = $state(1)</script>',
        '{#snippet display($effect)}<p>{$effect(1, 2)}</p>{/snippet}',
        '{#await load() then $inspect}<p>{$inspect(3, 4)}</p>{:catch error}<p>{$state.snapshot(a)}</p>{/await}',
      ].join('\n'),
      mutators: { 'acme/arguments': 'on' },
      plugins: { acme: ARGUMENTS },
      filename: 'src/App.svelte',
      skipped: true,
    })

    expect(diagnostics).toStrictEqual([])
    expect(mutants.map(mutant => mutant.replacement)).toStrictEqual([
      '$effect(2)',
      '$effect(1)',
      '$inspect(4)',
      '$inspect(3)',
    ])
    expect(
      skipped!.map(candidate => [candidate.rule, candidate.replacement]),
    ).toStrictEqual([
      ['compiler-macro', '$state()'],
      ['compiler-macro', '$state.snapshot()'],
    ])
  })

  it('drops a statement removal for the mutant that counts of a mutator whose other mutant does not', async () => {
    let { mutants, skipped } = await listMutants({
      mutators: { 'acme/dependencies': 'on', 'statement-removal': 'on' },
      code: 'useEffect(sync, [a, b])',
      plugins: { acme: EFFECTS },
      skipped: true,
    })
    let emptied = mutants.find(mutant => mutant.replacement === '[]')!

    expect(mutants.map(mutant => mutant.replacement)).toStrictEqual([
      'useEffect(sync)',
      '[]',
    ])
    expect(
      skipped!.map(candidate => [
        candidate.mutator,
        candidate.rule,
        candidate.reason,
        candidate.by,
      ]),
    ).toStrictEqual([
      [
        'statement-removal',
        'solitary',
        'a finer acme/dependencies mutant lies inside the code it removes, and killing that mutant needs a test that observes this code',
        {
          mutator: 'acme/dependencies',
          id: emptied.id,
          column: 17,
          line: 1,
        },
      ],
    ])
  })

  it.each([
    { place: 'the focus', ignored: 1, index: 2, line: 1 },
    { place: 'the call', ignored: 0, index: 0, line: 2 },
  ])(
    'places a plugin mutant at its focus for a comment above $place',
    async ({ ignored, index, line }) => {
      let code = ['f(', '  a,', '  [b],', ')']
        .toSpliced(index, 0, '// mootant-ignore-next-line acme/empty')
        .join('\n')
      let result = await listMutants({
        mutators: { 'acme/empty': 'on' },
        plugins: { acme: FOCUSED },
        code,
      })

      expect(result.ignored).toHaveLength(ignored)
      expect([...result.ignored, ...result.mutants]).toMatchObject([
        { focus: { column: 3, line: 4 }, line },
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

  it.each([
    {
      skip: {
        mutator: 'probe/remove',
        by: 'statement-removal',
        rule: 'duplicate',
      },
      name: 'prefers the original statement removal',
      kept: ['statement-removal'],
      code: 'sub.unsubscribe();',
    },
    {
      kept: [
        'probe/remove',
        'arithmetic-operator',
        'number-literal',
        'number-literal',
      ],
      skip: {
        mutator: 'statement-removal',
        by: 'arithmetic-operator',
        rule: 'solitary',
      },
      name: 'keeps a plugin copy of a statement removal that the solitary rule drops',
      code: 'sub.unsubscribe(1 + 2);',
    },
  ])('$name', async ({ code, kept, skip }) => {
    let { mutants, skipped } = await listMutants({
      plugins: {
        probe: {
          mutators: {
            remove: {
              create: () => ({
                ExpressionStatement: node => [
                  { countsForSolitary: true, text: ';', node },
                ],
              }),
              meta: { description: 'Removes a statement.' },
            },
          },
        },
      },
      mutators: { 'probe/remove': 'on' },
      extends: ['recommended'],
      skipped: true,
      code,
    })
    expect(mutants.map(mutant => mutant.mutator)).toStrictEqual(kept)
    expect(skipped).toMatchObject([
      {
        by: {
          id: mutants.find(mutant => mutant.mutator === skip.by)!.id,
          mutator: skip.by,
        },
        mutator: skip.mutator,
        rule: skip.rule,
      },
    ])
  })

  it.each(['recommended', 'strict'])(
    'prefers the built-in nested edit in %s',
    async preset => {
      let { mutants, skipped } = await listMutants({
        plugins: {
          probe: {
            mutators: {
              change: {
                create: ({ sourceCode }) => ({
                  JSXElement: node => [
                    {
                      text: sourceCode.getText(node).replace('a && b', 'a'),
                      node,
                    },
                  ],
                }),
                meta: { description: 'Changes a disabled condition.' },
              },
            },
          },
        },
        code: 'const button = <button disabled={a && b}/>',
        mutators: { 'probe/change': 'on' },
        filename: 'button.tsx',
        extends: [preset],
        skipped: true,
      })
      let original = mutants.find(candidate => candidate.replacement === 'a')!
      expect(original.mutator).toBe('logical-operator')
      expect(
        skipped!.find(skip => skip.mutator === 'probe/change'),
      ).toMatchObject({
        by: { mutator: 'logical-operator', id: original.id },
        rule: 'duplicate',
      })
    },
  )
})
