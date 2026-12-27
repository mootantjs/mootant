import { describe, expect, it } from 'vitest'

import { evaluateExpression } from '../../helpers/evaluate-expression'
import { listMutantTexts } from '../../helpers/list-mutant-texts'
import { listMutants } from '../../../core/testing/list-mutants'
import { listSkipped } from '../../helpers/list-skipped'
import { getKillSet } from '../../helpers/get-kill-set'

/**
 * Declarations of the catalog's examples for method-call.
 */
const DECLARATIONS = [
  'interface Query { filter(f: unknown): Query }',
  'declare let name: string',
  'declare let s: string',
  'declare let items: number[]',
  'declare let query: Query',
  'declare function isEven(n: number): boolean',
]

/**
 * Function with one limit or rounding, and the inputs of two tests.
 */
interface LimitCase {
  /**
   * Inputs that the function limits or rounds.
   */
  beyond: unknown[][]

  /**
   * Inputs whose result is the same without the limit or the rounding.
   */
  usual: unknown[][]

  /**
   * Mutant that drops the limit or the rounding.
   */
  dropped: string

  /**
   * Text of the function. Dates are read and written in UTC, so its results do
   * not depend on the time zone of the run.
   */
  code: string

  /**
   * What the function returns.
   */
  name: string
}

/**
 * Functions whose limit or rounding a test of usual values does not check.
 */
let limitCases: LimitCase[] = [
  {
    code: `function addMonths(time, count) {
      let date = new Date(time)
      let year = date.getUTCFullYear()
      let end = new Date(Date.UTC(year, date.getUTCMonth() + count + 1, 0))
      return end.setUTCDate(Math.min(date.getUTCDate(), end.getUTCDate()))
    }`,
    dropped:
      'Math.min(date.getUTCDate(), end.getUTCDate()) -> date.getUTCDate()',
    name: 'the same day of a later month',
    beyond: [[Date.UTC(2026, 0, 31), 1]],
    usual: [[Date.UTC(2026, 0, 15), 1]],
  },
  {
    code: 'function getLeft(total, used) { return Math.max(total - used, 0) }',
    dropped: 'Math.max(total - used, 0) -> total - used',
    name: 'what is left of a total',
    beyond: [[10, 12]],
    usual: [[10, 3]],
  },
  {
    code: `function getPages(count, size) {
      return Math.min(Math.ceil(count / size), 50)
    }`,
    dropped: 'Math.min(Math.ceil(count / size), 50) -> Math.ceil(count / size)',
    name: 'a limited number of pages',
    beyond: [[1000, 10]],
    usual: [[95, 10]],
  },
  {
    code: `function getPercent(part, whole) {
      return Math.round((part / whole) * 100)
    }`,
    dropped:
      'Math.round((part / whole) * 100) -> Math.floor((part / whole) * 100)',
    name: 'a percentage',
    beyond: [[2, 3]],
    usual: [[1, 4]],
  },
  {
    code: 'function getDifference(a, b) { return Math.abs(a - b) }',
    dropped: 'Math.abs(a - b) -> a - b',
    name: 'a difference',
    beyond: [[3, 5]],
    usual: [[5, 3]],
  },
  {
    code: 'function getHours(minutes) { return Math.trunc(minutes / 60) }',
    dropped: 'Math.trunc(minutes / 60) -> minutes / 60',
    name: 'whole hours',
    beyond: [[90]],
    usual: [[120]],
  },
  {
    code: `function getNights(from, to) {
      return Math.round((to - from) / 86_400_000)
    }`,
    dropped:
      'Math.round((to - from) / 86_400_000) -> Math.floor((to - from) / 86_400_000)',
    beyond: [[Date.UTC(2026, 2, 27, 23), Date.UTC(2026, 2, 30, 22)]],
    usual: [[Date.UTC(2026, 2, 28), Date.UTC(2026, 2, 31)]],
    name: 'nights over a change to summer time',
  },
]

describe('methodCall', () => {
  it.each([
    {
      expected: [
        'name.trim().toLowerCase() -> name.trim().toUpperCase()',
        'name.trim() -> name',
      ],
      code: 'let a = name.trim().toLowerCase()',
    },
    {
      expected: [
        'items.filter(isEven).sort() -> items.filter(isEven)',
        'items.filter(isEven) -> items',
      ],
      code: 'let a = items.filter(isEven).sort()',
    },
    { code: 'let a = query.filter(isEven)', expected: [] },
    {
      expected: [
        'Math.max(items.length, 1) -> items.length',
        'Math.max(items.length, 1) -> 1',
      ],
      code: 'let a = Math.max(items.length, 1)',
    },
    {
      expected: [
        "s.startsWith('#') -> s.endsWith('#')",
        'items.every(isEven) -> items.some(isEven)',
      ],
      code: "let a = s.startsWith('#') && items.every(isEven)",
    },
    { expected: ['items.slice() -> items'], code: 'let a = items.slice()' },
    { code: 'let a = s.slice(0)', expected: [] },
    { code: 'let a = s.substring(0)', expected: [] },
    { expected: ['s.slice(1) -> s'], code: 'let a = s.slice(1)' },
    { code: 'if (s.toUpperCase()) go()', expected: [] },
    { code: 'if (s.trimEnd()) go()', expected: [] },
    { code: 'let a = name.padStart(8).length', expected: [] },
    {
      expected: ['name.toUpperCase() -> name.toLowerCase()'],
      code: 'let a = name.toUpperCase().length',
    },
    {
      expected: [
        'items.slice().sort() -> items.slice()',
        'items.slice() -> items',
      ],
      code: 'let a = items.slice().sort()',
    },
    {
      expected: ['name.trimStart() -> name.trimEnd()'],
      code: 'let a = name.trimStart().length',
    },
  ])('mutates the catalog example $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [...DECLARATIONS, code]),
    ).toStrictEqual(expected)
  })

  it.each([
    "let a = answer.toLowerCase() === 'yes'",
    "let a = method.toUpperCase() !== 'GET'",
    "if (name.toLowerCase().includes('admin')) go()",
    "let a = code.toLowerCase() === '404'",
  ])('skips a case swap decided by a literal in %s', code => {
    expect(
      listMutantTexts('method-call', [
        'declare let answer: string',
        'declare let method: string',
        'declare let code: string',
        ...DECLARATIONS,
        code,
      ]),
    ).toStrictEqual([])
  })

  it('swaps only the lookup of a case-changed file name in a test', () => {
    expect(
      listMutantTexts('method-call', [
        'declare let file: string',
        "if (file.toLowerCase().endsWith('.md')) go()",
      ]),
    ).toStrictEqual([
      "file.toLowerCase().endsWith('.md') -> file.toLowerCase().startsWith('.md')",
    ])
  })

  it('keeps the case swap of a lookup in a value position', () => {
    expect(
      listMutantTexts('method-call', [
        ...DECLARATIONS,
        "const isAdmin = name.toLowerCase().includes('admin')",
      ]),
    ).toStrictEqual(['name.toLowerCase() -> name.toUpperCase()'])
  })

  it.each([
    {
      expected: [
        'value?.trim().toLowerCase() -> value?.trim().toUpperCase()',
        'value?.trim().toLowerCase() -> value?.toLowerCase()',
      ],
      code: 'let a = value?.trim().toLowerCase()',
    },
    {
      expected: ['user?.name.trim() -> user?.name'],
      code: 'let a = user?.name.trim()',
    },
    {
      expected: ['list?.filter(isEven).length -> list?.length'],
      code: 'let a = list?.filter(isEven).length',
    },
    {
      expected: [
        'items?.filter(isEven).sort() -> items?.filter(isEven)',
        'items?.filter(isEven).sort() -> items?.sort()',
      ],
      code: 'let a = items?.filter(isEven).sort()',
    },
    {
      expected: [
        'value?.trim()!.toLowerCase() -> value?.trim()!.toUpperCase()',
        'value?.trim()!.toLowerCase() -> value!?.toLowerCase()',
      ],
      code: 'let a = value?.trim()!.toLowerCase()',
    },
  ])('edits the chain root of $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [
        'declare let value: string | undefined',
        'declare let user: { name: string } | undefined',
        'declare let list: number[] | undefined',
        ...DECLARATIONS,
        code,
      ]),
    ).toStrictEqual(expected)
  })

  it('removes the filter in plain JavaScript', () => {
    expect(
      listMutantTexts(
        'method-call',
        ['let a = list.filter(Boolean).length > 0'],
        {
          file: 'example.js',
        },
      ),
    ).toStrictEqual(['list.filter(Boolean) -> list'])
  })

  it('mutates receivers of any type with the strict preset', () => {
    expect(
      listMutantTexts(
        'method-call',
        [...DECLARATIONS, 'let a = query.filter(isEven)'],
        {
          preset: 'strict',
        },
      ),
    ).toStrictEqual(['query.filter(isEven) -> query'])
  })

  it.each([
    { expected: ['v?.trim()![0] -> v!?.[0]'], code: 'let a = v?.trim()![0]' },
    { expected: ['v?.trim()!() -> v!?.()'], code: 'let a = v?.trim()!()' },
    { expected: ['v?.trim()! -> v!'], code: 'let a = v?.trim()!' },
    { expected: ['v?.trim() -> v'], code: 'let a = v?.trim()' },
    { expected: ['v.trim?.() -> v'], code: 'let a = v.trim?.()' },
    {
      expected: ['v?.trim()?.length -> v?.length'],
      code: 'let a = v?.trim()?.length',
    },
    {
      expected: ['list?.filter(f)[0] -> list?.[0]'],
      code: 'let a = list?.filter(f)[0]',
    },
    { code: 'let a = s.trim()?.length', expected: ['s.trim() -> s'] },
  ])('moves the optional link of $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [
        'declare let v: string | undefined',
        'declare let list: number[] | undefined',
        'declare let s: string',
        'declare function f(n: number): boolean',
        code,
      ]),
    ).toStrictEqual(expected)
  })

  it.each(['delete s.trim()', 'delete s?.trim()'])(
    'skips a call that no switch can wrap in %s',
    code => {
      expect(
        listMutantTexts('method-call', ['declare let s: string', code]),
      ).toStrictEqual([])
    },
  )

  it.each([
    { code: 'let a = s.substring()', expected: [] },
    { code: 'let a = s.substr()', expected: [] },
    { code: 'let a = s.substr(0)', expected: [] },
    { code: 'let a = s.slice(0, undefined)', expected: [] },
    { code: 'let a = s.substr(0, undefined)', expected: [] },
    { code: 'let a = s.slice(0, (s).length)', expected: [] },
    { code: 'let a = (s).substring(0, s.length)', expected: [] },
    { code: 'let a = s.substr(0, s.length)', expected: [] },
    {
      expected: ['items.slice(0, items.length) -> items'],
      code: 'let a = items.slice(0, items.length)',
    },
    { expected: ['s.slice(0, 3) -> s'], code: 'let a = s.slice(0, 3)' },
    {
      expected: ['s.slice(0, 1, 2) -> s'],
      code: 'let a = s.slice(0, 1, 2)',
    },
    {
      expected: ['s.slice(0, name.length) -> s'],
      code: 'let a = s.slice(0, name.length)',
    },
    {
      expected: ['s.slice(0, s[key]) -> s'],
      code: 'let a = s.slice(0, s[key])',
    },
    {
      expected: ['s.slice(0, s.size) -> s'],
      code: 'let a = s.slice(0, s.size)',
    },
    {
      code: 'function f(undefined) { return s.slice(0, undefined) }',
      expected: ['s.slice(0, undefined) -> s'],
    },
  ])('decides the identity of $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [
        ...DECLARATIONS,
        'declare let key: number',
        code,
      ]),
    ).toStrictEqual(expected)
  })

  it.each([
    "let a = items.length > 1 && s.toLowerCase().includes('a')",
    "function f(): boolean { return s.toLowerCase().includes('a') }",
    "function f(): boolean { const ok = s.toLowerCase().includes('a'); return ok }",
    "if (v?.toLowerCase().includes('a')) go()",
    "let a = s.toLocaleUpperCase() == 'A'",
    "let a = 'yes' !== s.toLowerCase()",
  ])('skips a case swap decided by a literal lookup in %s', code => {
    expect(
      listMutantTexts('method-call', [
        'declare let v: string | undefined',
        ...DECLARATIONS,
        code,
      ]),
    ).toStrictEqual([])
  })

  it.each([
    {
      expected: [
        "s.toLowerCase().startsWith('!') -> s.toLowerCase().endsWith('!')",
      ],
      code: "if (s.toLowerCase().startsWith('!')) go()",
    },
    {
      expected: [
        "s.toUpperCase().endsWith('!') -> s.toUpperCase().startsWith('!')",
      ],
      code: "if (s.toUpperCase().endsWith('!')) go()",
    },
  ])(
    'skips the case swap under a position-free lookup in $code',
    ({ expected, code }) => {
      expect(
        listMutantTexts('method-call', [...DECLARATIONS, code]),
      ).toStrictEqual(expected)
    },
  )

  it.each([
    {
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
      code: "let a = s.toLowerCase() + 'a'",
    },
    {
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
      code: "let a = s.toLowerCase() === 'A'",
    },
    {
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
      code: 'let a = s.toLowerCase()[0]',
    },
    {
      expected: [
        's.toLowerCase().trim() -> s.toLowerCase()',
        's.toLowerCase() -> s.toUpperCase()',
      ],
      code: 'let a = s.toLowerCase().trim()',
    },
    {
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
      code: 'let a = f(s.toLowerCase().includes)',
    },
    {
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
      code: 'if (s.toLowerCase().includes()) go()',
    },
    {
      code: "if (s.toLowerCase().includes('Admin')) go()",
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
    },
    {
      code: "let a = s.toUpperCase().indexOf('!') === 2",
      expected: ['s.toUpperCase() -> s.toLowerCase()'],
    },
    {
      code: "if (s.toLowerCase().indexOf('a') === -1) go()",
      expected: ['s.toLowerCase() -> s.toUpperCase()'],
    },
    {
      code: "let a = s.toUpperCase().lastIndexOf('!') > 0",
      expected: ['s.toUpperCase() -> s.toLowerCase()'],
    },
    {
      expected: ['s.toUpperCase() -> s.toLowerCase()'],
      code: "let a = s.toUpperCase().search('!') > 0",
    },
    {
      code: "if (s.toUpperCase().includes('!', 2)) go()",
      expected: ['s.toUpperCase() -> s.toLowerCase()'],
    },
    {
      expected: [
        "s.toUpperCase().startsWith('!', 2) -> s.toUpperCase().endsWith('!', 2)",
        's.toUpperCase() -> s.toLowerCase()',
      ],
      code: "if (s.toUpperCase().startsWith('!', 2)) go()",
    },
    {
      expected: [
        "s.toUpperCase().endsWith('!', 3) -> s.toUpperCase().startsWith('!', 3)",
        's.toUpperCase() -> s.toLowerCase()',
      ],
      code: "if (s.toUpperCase().endsWith('!', 3)) go()",
    },
  ])('keeps the case swap of $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [
        'declare function f(x: unknown): string',
        ...DECLARATIONS,
        code,
      ]),
    ).toStrictEqual(expected)
  })

  it.each([
    {
      expected: ['(Math).floor(x) -> (Math).ceil(x)'],
      code: 'let a = (Math).floor(x)',
    },
    {
      expected: ['(Math).min(x, y) -> x', '(Math).min(x, y) -> y'],
      code: 'let a = (Math).min(x, y)',
    },
    { code: 'let a = Math.max(1, 2); function Math() {}', expected: [] },
    { code: 'let a = Math.abs(x); function Math() {}', expected: [] },
    { code: 'let a = numbers.max(1, 2)', expected: [] },
    { code: 'let a = numbers.round(x)', expected: [] },
    { code: 'let a = numbers.trunc(x)', expected: [] },
    { code: "let a = 'x'.every(f)", expected: [] },
    { code: 'let a = items.trim()', expected: [] },
    {
      code: 'class B extends A { f() { return super.slice(1) } }',
      expected: [],
    },
  ])('gates the receiver of $code', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [...DECLARATIONS, code]),
    ).toStrictEqual(expected)
  })

  it('swaps a method of another receiver with anyReceiver', () => {
    expect(
      listMutantTexts('method-call', ['let a = numbers.max(x, y)'], {
        mutators: { 'method-call': ['on', { anyReceiver: true }] },
      }),
    ).toStrictEqual(['numbers.max(x, y) -> numbers.min(x, y)'])
  })

  it.each<[string, string[]]>([
    ['let a = dayjs.max(b, c)', ['dayjs.max(b, c) -> dayjs.min(b, c)']],
    ['let a = _.max(list)', ['_.max(list) -> _.min(list)']],
    ['let a = _.round(b, 2)', []],
    ['let a = numbers.abs(b)', []],
    ['let a = numbers.trunc(b)', []],
    [
      'let Math = load(); let a = Math.max(b, c)',
      ['Math.max(b, c) -> Math.min(b, c)'],
    ],
    ['let Math = load(); let a = Math.abs(b)', []],
  ])('only swaps methods outside the global Math in %s', (code, expected) => {
    expect(
      listMutantTexts('method-call', [code], { preset: 'strict' }),
    ).toStrictEqual(expected)
  })

  describe.each(['example.js', 'example.ts'])('Math in %s', file => {
    it.each<[string, string[]]>([
      ['Math.min(day, max)', ['day', 'max']],
      ['Math.max(total, 0)', ['total', '0']],
      ['Math.abs(a - b)', ['a - b']],
      ['Math.trunc(x / 60)', ['x / 60']],
      ['Math.round(share)', ['Math.floor(share)']],
      ['Math.max(...list)', ['Math.min(...list)']],
      ['Math.max(0, ...list)', ['Math.min(0, ...list)']],
      ['Math.min(a, b, c)', ['Math.max(a, b, c)']],
      ['Math.floor(x)', ['Math.ceil(x)']],
      ['Math.ceil(x)', ['Math.floor(x)']],
      ['Math.abs(...list)', []],
      ['Math.round()', []],
    ])('replaces %s', (call, expected) => {
      expect(
        listMutantTexts('method-call', [`let result = ${call}`], { file }),
      ).toStrictEqual(expected.map(text => `${call} -> ${text}`))
    })

    it('replaces each of two nested limits', () => {
      expect(
        listMutantTexts(
          'method-call',
          ['let share = Math.min(Math.max(x, 0), 100)'],
          { file },
        ),
      ).toStrictEqual([
        'Math.min(Math.max(x, 0), 100) -> Math.max(x, 0)',
        'Math.min(Math.max(x, 0), 100) -> 100',
        'Math.max(x, 0) -> x',
        'Math.max(x, 0) -> 0',
      ])
    })
  })

  it.each<[string, string[]]>([
    ['let x = Math.abs(a - b) * 2', ['let x = (a - b) * 2']],
    ['let x = -Math.abs(-a)', ['let x = -(-a)']],
    [
      'let x = a ?? Math.max(b || c, 0)',
      ['let x = a ?? (b || c)', 'let x = a ?? 0'],
    ],
    ['let x = Math.abs((a - b))', ['let x = a - b']],
    ['let x = Math.max((0), a)', ['let x = 0', 'let x = a']],
    ['let x = f(Math.abs((a, b)))', ['let x = f((a, b))']],
    ['let x = Math.max(a, a)', ['let x = a']],
    ['let x = Math.max?.(a, b)', ['let x = a', 'let x = b']],
    [
      'let x = Math?.max(a - b, 0).toFixed(2)',
      ['let x = (a - b).toFixed(2)', 'let x = (0).toFixed(2)'],
    ],
  ])('writes an argument of %s as the call reads', async (code, expected) => {
    let { mutants } = await listMutants({
      mutators: { 'method-call': 'on' },
      code,
    })

    expect(mutants.map(mutant => mutant.code)).toStrictEqual(expected)
  })

  it('leaves the 0 of a returned limit to one mutant', () => {
    let code = 'function getLeft(total) { return Math.max(total, 0) }'
    let texts = ['Math.max(total, 0) -> total', 'Math.max(total, 0) -> 0']

    expect(listMutantTexts('method-call', [code])).toStrictEqual(texts)
    expect(listSkipped('return-value', code)).toStrictEqual([
      'Math.max(total, 0) -> 0 (subsumed solitary)',
    ])
    expect(
      listMutantTexts('method-call', [code], { preset: 'strict' }),
    ).toStrictEqual(texts)
    expect(
      listSkipped('return-value', code, { preset: 'strict' }),
    ).toStrictEqual(['Math.max(total, 0) -> 0 (duplicate duplicate)'])
  })

  it('leaves out both sides of a limit that advances a loop without timeouts', () => {
    let code = 'while (i < end) { i = Math.min(i + size, end) }'
    let texts = [
      'Math.min(i + size, end) -> i + size',
      'Math.min(i + size, end) -> end',
    ]

    expect(listMutantTexts('method-call', [code])).toStrictEqual([])
    expect(listSkipped('method-call', code)).toStrictEqual(
      texts.map(text => `${text} (timeout loop-advance)`),
    )
    expect(
      listMutantTexts('method-call', [code], { preset: 'strict' }),
    ).toStrictEqual(texts)
  })

  it.each(['recommended', 'strict'])(
    'gives no two mutants with the same file in %s',
    async preset => {
      let { mutants } = await listMutants({
        code: [
          ...limitCases.map(({ code }) => code),
          'function clamp(x) { return Math.min(Math.max(x, 0), 100) }',
          'const same = x => Math.max(x, x)',
          'const zero = x => Math.max((0), x)',
          'const none = x => Math.min(0, x)',
        ].join('\n'),
        filename: 'example.js',
        extends: [preset],
      })
      let files = mutants.map(mutant => mutant.code)

      expect(files.length).toBeGreaterThan(limitCases.length)
      expect(files).toStrictEqual([...new Set(files)])
    },
  )

  describe('tests of a limit or a rounding', () => {
    /**
     * Calls the function of a snippet with the inputs of a test.
     *
     * @param code - Text of the function.
     * @param inputs - Arguments of each call.
     * @returns Result of each call as text.
     */
    function runCode(code: string, inputs: unknown[][]): string[] {
      return evaluateExpression(
        `(${code})(...values)`,
        ['values'],
        inputs.map(input => [input]),
      ).map(String)
    }

    it.each(limitCases)(
      'need an input beyond the usual ones for $name',
      async ({ dropped, beyond, usual, code }) => {
        let { mutants } = await listMutants({
          mutators: { 'arithmetic-operator': 'on', 'method-call': 'on' },
          filename: 'example.js',
          code,
        })

        /**
         * Lists the mutants that give the results of the function.
         *
         * @param inputs - Arguments of each call of the test.
         * @returns Mutants that the test does not kill.
         */
        function listSurvivors(inputs: unknown[][]): string[] {
          let results = runCode(code, inputs)
          return mutants
            .filter(
              mutant =>
                getKillSet(results, runCode(mutant.code, inputs)).size === 0,
            )
            .map(mutant => `${mutant.original} -> ${mutant.replacement}`)
        }

        expect(mutants.length).toBeGreaterThan(1)
        expect(listSurvivors(usual)).toStrictEqual([dropped])
        expect(listSurvivors([...usual, ...beyond])).toStrictEqual([])
      },
    )
  })

  it.each([
    {
      expected: ['rows.filter((row) => row.name) -> rows'],
      code: 'let a = rows.filter((row) => row.name)',
    },
    { expected: ['s.slice(-1) -> s'], code: 'let a = s.slice(-1)' },
  ])('owns the removal that $code stands for', ({ expected, code }) => {
    expect(
      listMutantTexts('method-call', [code], { file: 'example.js' }),
    ).toStrictEqual(expected)
  })

  it.each<[string, string[]]>([
    [
      'declare let s: string; if (s.toUpperCase()) go()',
      ['s.toUpperCase() -> s.toLowerCase() (equivalent truth-keeping-swap)'],
    ],
    [
      'declare let s: string; n = s.padStart(8).length',
      ['s.padStart(8) -> s.padEnd(8) (equivalent length-keeping-swap)'],
    ],
    [
      'declare let s: string; e = s.slice(0)',
      ['s.slice(0) -> s (equivalent identity-call)'],
    ],
    [
      'interface Q { filter(f: unknown): Q }; declare let q: Q; q.filter(f)',
      ['q.filter(f) -> q (noise receiver-type)'],
    ],
    [
      'm = foo.max(1, 2)',
      ['foo.max(1, 2) -> foo.min(1, 2) (noise receiver-type)'],
    ],
    [
      "declare let s: string; if (s.toLowerCase() === 'yes') go()",
      ['s.toLowerCase() -> s.toUpperCase() (owned O17)'],
    ],
    [
      "declare let s: string; if (s.toUpperCase() === '404') go()",
      ['s.toUpperCase() -> s.toLowerCase() (equivalent caseless-literal)'],
    ],
    [
      "declare let s: string; if (s.toLowerCase().includes('#')) go()",
      ['s.toLowerCase() -> s.toUpperCase() (equivalent caseless-literal)'],
    ],
    [
      'class A extends B { m() { return super.trim() } }',
      ['super.trim() -> super (invalid invalid-target)'],
    ],
    ['delete s?.trim().x', ['s?.trim().x -> s?.x (invalid invalid-target)']],
    ['declare let s: string; use(s.trim())', []],
  ])('lists the skipped mutants of %s', (source, expected) => {
    expect(listSkipped('method-call', source)).toStrictEqual(expected)
  })
})
