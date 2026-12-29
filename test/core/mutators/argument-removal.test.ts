import { describe, expect, it } from 'vitest'

import { listMutatedSources } from '../../helpers/list-mutated-sources'
import { generateCandidates } from '../../helpers/generate-candidates'
import { listMutantTexts } from '../../helpers/list-mutant-texts'
import { listSkipped } from '../../helpers/list-skipped'

const ID = 'argument-removal'
const FORMAT = 'function format(date: Date, locale?: string) {}'
const STRICT = { preset: 'strict' }

describe('argumentRemoval', () => {
  it.each([
    [
      "function formatPrice(total: number, currency = 'EUR') {}",
      'formatPrice(total, order.currency)',
      'formatPrice(total)',
    ],
    ['const load = (filter?: Filter) => {}', 'load(filter)', 'load()'],
    [FORMAT, 'format(date, getLocale())', 'format(date)'],
    [FORMAT, 'format(date, locale,)', 'format(date,)'],
    [FORMAT, 'format(\n  date,\n  locale,\n)', 'format(\n  date,\n)'],
    [FORMAT, 'format(date /* day */, locale)', 'format(date /* day */)'],
    [FORMAT, 'format?.(date, locale)', 'format?.(date)'],
    [FORMAT, 'format?.(date, locale).length', 'format?.(date).length'],
    [FORMAT, 'format(date, (locale))', 'format(date)'],
    [FORMAT, 'format(date, locale!)', 'format(date)'],
    [FORMAT, 'format(date, null)', 'format(date)'],
    [FORMAT, 'format(date, {})', 'format(date)'],
    [
      'function format(this: void, date: Date, locale?: string) {}',
      'format(date, locale)',
      'format(date)',
    ],
    [
      'function format(date: Date, { locale }: Options = {}) {}',
      'format(date, options)',
      'format(date)',
    ],
    [
      'function format(date: Date, locale?: string, ...rest: string[]) {}',
      'format(date, locale)',
      'format(date)',
    ],
  ])('removes the last argument: %s %s', (declaration, call, expected) => {
    expect(listMutantTexts(ID, [declaration, `x = ${call}`])).toStrictEqual([
      `${call} -> ${expected}`,
    ])
  })

  it('removes the last argument of a method called on this', () => {
    expect(
      listMutantTexts(ID, [
        'class Api {',
        '  stream(path: string, headers: Headers, type?: string) {}',
        '  get() { this.stream(path, headers, type) }',
        '}',
      ]),
    ).toStrictEqual([
      'this.stream(path, headers, type) -> this.stream(path, headers)',
    ])
  })

  it('removes the last argument of a recursive call', () => {
    expect(
      listMutantTexts(ID, [
        'function walk(node: Node, seen = new Set<Node>()) {',
        '  walk(child, seen)',
        '}',
      ]),
    ).toStrictEqual(['walk(child, seen) -> walk(child)'])
  })

  it('needs no types for a default value', () => {
    expect(
      listMutantTexts(
        ID,
        [
          "function formatPrice(total, currency = 'EUR') {}",
          'formatPrice(total, currency)',
        ],
        { file: 'example.js' },
      ),
    ).toStrictEqual(['formatPrice(total, currency) -> formatPrice(total)'])
  })

  it.each(["'short'", '10', 'true', '[a]', '[]', '{ short: a }', 'a + b'])(
    'leaves %s to the mutants inside it in recommended and removes it in strict',
    argument => {
      let lines = [FORMAT, `format(date, ${argument})`]

      expect(listMutantTexts(ID, lines)).toStrictEqual([])
      expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([
        `format(date, ${argument}) -> format(date)`,
      ])
    },
  )

  it.each([
    [FORMAT, 'format(date, undefined)'],
    [FORMAT, 'format(date, (undefined as string | undefined))'],
    [FORMAT, 'format(...dates, locale)'],
    [FORMAT, 'format(date, ...locales)'],
    [FORMAT, 'format(date)'],
    [FORMAT, 'format()'],
    [FORMAT, 'format(date, locale, zone)'],
    [
      'function format(date: Date, ...rest: string[]) {}',
      'format(date, locale)',
    ],
    [
      'function format(date: Date, locale: string | undefined) {}',
      'format(date, locale)',
    ],
    [
      'function format(this: void, date = now, locale: string) {}',
      'format(date, locale)',
    ],
    [
      "const format: (date: Date, locale: string) => void = (date, locale = 'en') => {}",
      'format(date, locale)',
    ],
    ["import { format } from './format'", 'format(date, locale)'],
    ['function require(name?: string) {}', 'require(name)'],
  ])('leaves the call alone: %s %s', (declaration, call) => {
    let lines = [declaration, call]

    expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([])
    expect(listSkipped(ID, lines.join('\n'), STRICT)).toStrictEqual([])
  })

  it('removes an argument named undefined that is not the global', () => {
    expect(
      listMutantTexts(ID, [
        FORMAT,
        'function show(undefined) { format(date, undefined) }',
      ]),
    ).toStrictEqual(['format(date, undefined) -> format(date)'])
  })

  it.each([
    ['strict = false', 'false', 'false'],
    ['strict = false', '(false as boolean)', 'false'],
    ['strict = false as boolean', 'false', 'false'],
    ["mode = 'fast'", "'fast'", "'fast'"],
    ["mode = 'fast'", '`fast`', "'fast'"],
    ['depth = -1', '-1', '-1'],
    ['depth = 0x10', '16', '0x10'],
    ['size = 1n', '1n', '1n'],
    ['parent: Node | null = null', 'null', 'null'],
  ])(
    'skips an argument equal to the default value: %s and %s',
    (parameter, argument, shown) => {
      let { skipped, mutants } = generateCandidates(
        `function parse(text: string, ${parameter}) {} parse(text, ${argument})`,
        STRICT,
      )

      expect(mutants.filter(({ mutator }) => mutator === ID)).toStrictEqual([])
      expect(skipped.filter(({ mutator }) => mutator === ID)).toMatchObject([
        {
          reason: `the parameter is ${shown} by default`,
          category: 'equivalent',
          rule: 'default-option',
        },
      ])
    },
  )

  it.each([
    ['strict = false', 'true'],
    ['strict?: boolean', 'false'],
    ['depth = 0', '-0'],
    ['depth = 1', "'1'"],
    ['parent = root', 'null'],
    ['parent: Node | null = null', 'root'],
    ['pattern = /a/u', '/a/u'],
    ['options = {}', '{}'],
    ['list = []', '[]'],
    ['name = other', 'other'],
  ])('keeps the removal of another value: %s and %s', (parameter, argument) => {
    expect(
      listMutantTexts(
        ID,
        [
          `function parse(text: string, ${parameter}) {}`,
          `parse(text, ${argument})`,
        ],
        STRICT,
      ),
    ).toStrictEqual([`parse(text, ${argument}) -> parse(text)`])
  })

  it.each([
    ['private parse', 'this.parse'],
    ['#parse', 'this.#parse'],
  ])(
    'skips the default value of the method %s, which no subclass changes',
    (method, callee) => {
      let lines = [
        `class Parser { ${method}(text: string, strict = false) {}`,
        `run() { ${callee}(text, false) } }`,
      ]

      expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([])
      expect(listSkipped(ID, lines.join('\n'), STRICT)).toStrictEqual([
        `${callee}(text, false) -> ${callee}(text) (equivalent default-option)`,
      ])
    },
  )

  it.each(['parse', 'public parse', 'protected parse'])(
    'keeps the default value of the method %s, which a subclass may change',
    method => {
      expect(
        listMutantTexts(
          ID,
          [
            `class Parser { ${method}(text: string, strict = false) {}`,
            'run() { this.parse(text, false) } }',
          ],
          STRICT,
        ),
      ).toStrictEqual(['this.parse(text, false) -> this.parse(text)'])
    },
  )

  it('keeps the removal of the whole call', () => {
    let lines = [FORMAT, 'format(date, locale)']

    expect(listMutantTexts('statement-removal', lines)).toHaveLength(1)
    expect(listMutantTexts(ID, lines)).toHaveLength(1)
  })

  it('changes the script of a component and not its template', () => {
    let lines = [
      '<script setup lang="ts">',
      FORMAT,
      'let label = format(date, locale)',
      '</script>',
      '<template>{{ format(date, locale) }}</template>',
    ]

    expect(
      listMutatedSources(ID, lines.join('\n'), {
        file: 'example.vue',
        ...STRICT,
      }),
    ).toStrictEqual([lines.with(2, 'let label = (format(date))').join('\n')])
  })
})
