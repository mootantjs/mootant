import type {
  VariableDeclaration,
  ObjectExpression,
  ArrayExpression,
  CallExpression,
  NewExpression,
  Node,
} from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { RegisteredSkipRule } from '../../../types/mutant/registered-skip-rule'
import type { TemplateExpression } from '../../../types/source/template-expression'
import type { MutatorContext } from '../../../types/mutator/mutator-context'
import type { ActiveMutator } from '../../../types/mutator/active-mutator'
import type { Replacement } from '../../../types/mutator/replacement'
import type { Mutator } from '../../../types/mutator/mutator'

import { parseIgnoreDirectives } from '../../../core/ignore/parse-ignore-directives'
import { collectCandidates } from '../../../core/generate/collect-candidates'
import { createIgnoreRules } from '../../../core/ignore/create-ignore-rules'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Settings of one collection run.
 */
interface CollectSetup {
  /**
   * Template code the snippet stands for, if any.
   */
  expressions?: TemplateExpression[]

  /**
   * Ids of the mutators that `isEnabled` and `isActive` answer true for; every
   * id when omitted.
   */
  enabled?: Set<string>

  /**
   * Whether mutants that may cause timeouts are kept.
   */
  timeouts?: boolean

  /**
   * Whether skipped replacements are collected.
   */
  skipped?: boolean

  /**
   * Path of the snippet; `example.ts` when omitted.
   */
  file?: string
}

/**
 * Collection of a snippet with the contexts the mutators received.
 */
type Collection = ReturnType<typeof collectCandidates> & {
  contexts: MutatorContext[]
}

/**
 * Ids that ignore directives of the snippets may list.
 */
let knownMutatorIds = new Set(['second', 'first', 'other'])

/**
 * Collects the candidates of a snippet, with the ignore rules of its comments.
 *
 * @param lines - Source lines, joined with line feeds.
 * @param mutators - Active mutators in rank order.
 * @param setup - Preset settings of the run.
 * @returns Candidates, diagnostics and the contexts the mutators received.
 */
function collect(
  lines: string[],
  mutators: ActiveMutator[],
  setup: CollectSetup = {},
): Collection {
  let { sourceCode, parsed, syntax, hints, tree } = createTestFile(
    lines.join('\n'),
    setup.file,
  )
  let { directives } = parseIgnoreDirectives(parsed, knownMutatorIds)
  let { rules } = createIgnoreRules(parsed, directives)
  let contexts: MutatorContext[] = []
  let recorded = mutators.map(active => ({
    ...active,
    mutator: {
      ...active.mutator,
      create(context: MutatorContext) {
        contexts.push(context)
        return active.mutator.create(context)
      },
    },
  }))
  let result = collectCandidates({
    services: {
      settings: Object.freeze({
        timeouts: setup.timeouts ?? false,
        coarseMutants: false,
        templates: true,
        loggers: [],
      }),
      isEnabled: id => setup.enabled?.has(id) ?? true,
      isActive: id => setup.enabled?.has(id) ?? true,
      sourceCode,
      syntax,
      hints,
    },
    expressions: setup.expressions ?? null,
    skipped: setup.skipped ?? false,
    mutators: recorded,
    parsed,
    rules,
    tree,
  })
  return { ...result, contexts }
}

/**
 * Turns a mutator on with empty options.
 *
 * @param id - Id of the mutator.
 * @param rank - Rank of the mutator.
 * @param create - Creates the visitors of the mutator.
 * @returns Active mutator.
 */
function activate(
  id: string,
  rank: number,
  create: Mutator['create'],
): ActiveMutator {
  return {
    mutator: { meta: { description: 'Test.' }, create },
    options: Object.freeze({}),
    rank,
    id,
  }
}

/**
 * Creates visitors that record the text of every identifier they receive.
 *
 * @param visits - List the visits are appended to.
 * @param id - Id of the mutator, written before each text.
 * @returns The `create` function of a mutator.
 */
function recordIdentifiers(visits: string[], id: string): Mutator['create'] {
  return context => ({
    Identifier(node) {
      visits.push(`${id} ${context.sourceCode.getText(node)}`)
      return []
    },
  })
}

describe('collectCandidates', () => {
  it('dispatches nodes in pre-order to the mutators in rank order', () => {
    let visits: string[] = []

    collect(
      ['a + b'],
      [
        activate('first', 0, recordIdentifiers(visits, 'first')),
        activate('second', 1, recordIdentifiers(visits, 'second')),
      ],
    )

    expect(visits).toStrictEqual(['first a', 'second a', 'first b', 'second b'])
  })

  it('passes the parent through parentheses', () => {
    let parents: (undefined | string)[] = []

    collect(
      ['((a))'],
      [
        activate('first', 0, () => ({
          Identifier(_node, parent) {
            parents.push(parent?.type)
            return []
          },
        })),
      ],
    )

    expect(parents).toStrictEqual(['ExpressionStatement'])
  })

  it('gives each mutator its id, options and the shared services', () => {
    let options = Object.freeze({ deep: true })
    let { contexts } = collect(
      ['a'],
      [{ ...activate('first', 0, () => ({})), options }],
      { timeouts: true },
    )
    let [context] = contexts

    expect(context).toMatchObject({
      settings: { timeouts: true },
      file: 'example.ts',
      id: 'first',
      options,
    })
    expect(context!.isActive('first', context!.sourceCode.program)).toBe(true)
    expect(context!.isEnabled('first')).toBe(true)
    expect(context!.hints.getType).toBeTypeOf('function')
    expect(context!.syntax.isLoopTest).toBeTypeOf('function')
  })

  it('answers isEnabled and isActive for an id with ./ as an id of the plugin of the mutator', () => {
    let { contexts } = collect(
      ['a'],
      [
        activate('acme/first', 0, () => ({})),
        activate('second', 1, () => ({})),
      ],
      { enabled: new Set(['acme/other', 'other']) },
    )
    let [plugin, core] = contexts
    let { program } = plugin!.sourceCode

    expect([
      plugin!.isEnabled('./other'),
      plugin!.isActive('./other', program),
      plugin!.isEnabled('./second'),
      core!.isEnabled('./other'),
      core!.isActive('./other', program),
      core!.isEnabled('./first'),
    ]).toStrictEqual([true, true, false, true, true, false])
  })

  it('names the justifying mutant of a skip with ./ by an id of the plugin of the mutator', () => {
    let { skipped } = collect(
      ['x = a + b'],
      [
        activate('acme/first', 0, () => ({
          BinaryExpression: node => [
            {
              skip: {
                by: { mutator: './other', node: node.right },
                reason: 'Owned.',
                rule: 'O1',
              },
              text: 'a',
              node,
            },
          ],
        })),
      ],
      { skipped: true },
    )

    expect(skipped.map(candidate => candidate.by)).toStrictEqual([
      { mutator: 'acme/other', start: 8, id: null },
    ])
  })

  it('turns replacements into candidates in emission order', () => {
    let { candidates } = collect(
      ['function f() {', '  return 1', '}'],
      [
        activate('first', 0, () => ({
          ReturnStatement(node) {
            return [
              { solitary: [node, node.argument!], text: '', node },
              { solitary: [], text: ';', node },
            ]
          },
        })),
        activate('second', 1, () => ({
          Literal(node) {
            return [{ text: '2', node }]
          },
        })),
      ],
    )

    expect(
      candidates.map(({ registered, ...candidate }) => ({
        ...candidate,
        mutator: registered.id,
      })),
    ).toStrictEqual([
      {
        solitary: [
          { start: 17, end: 25 },
          { start: 24, end: 25 },
        ],
        ignoreRule: null,
        mutator: 'first',
        kind: 'block',
        emission: 0,
        scope: 'f',
        start: 17,
        text: '',
        end: 25,
      },
      {
        ignoreRule: null,
        mutator: 'first',
        solitary: null,
        kind: 'block',
        emission: 1,
        scope: 'f',
        start: 17,
        text: ';',
        end: 25,
      },
      {
        kind: 'expression',
        mutator: 'second',
        ignoreRule: null,
        solitary: null,
        emission: 2,
        scope: 'f',
        start: 24,
        text: '2',
        end: 25,
      },
    ])
  })

  it.each([
    {
      directive: '// mootant-ignore-next-line first: kept apart',
      rule: 'next-line',
    },
    { directive: '// mootant-ignore-next-line other', rule: null },
    { directive: '// mootant-ignore-file', rule: 'file' },
  ])(
    'finds the ignore rule of a candidate under $directive',
    ({ directive, rule }) => {
      let { candidates } = collect(
        [directive, 'x = 1'],
        [
          activate('first', 0, () => ({
            Literal(node) {
              return [{ text: '2', node }]
            },
          })),
        ],
      )

      expect(candidates[0]!.ignoreRule?.kind ?? null).toBe(rule)
    },
  )

  it.each([
    { timeouts: false, count: 0 },
    { timeouts: true, count: 1 },
  ])(
    'keeps a replaced loop-advance value only with timeouts $timeouts',
    ({ timeouts, count }) => {
      let { candidates } = collect(
        ['while (!done) {', '  done = check()', '}'],
        [
          activate('first', 0, () => ({
            CallExpression(node) {
              return [{ text: 'true', node }]
            },
          })),
        ],
        { timeouts },
      )

      expect(candidates).toHaveLength(count)
    },
  )

  it.each([
    { id: 'optional-chaining', count: 1 },
    { id: 'other', count: 0 },
  ])(
    'leaves a loop-advance chain without timeouts to optional-chaining ($id)',
    ({ count, id }) => {
      let { candidates } = collect(
        ['while (cursor) {', '  cursor = page?.next', '}'],
        [
          activate(id, 0, () => ({
            ChainExpression(node) {
              return [{ text: 'page.next', node }]
            },
          })),
        ],
      )

      expect(candidates).toHaveLength(count)
    },
  )

  it('skips only a literal change in a timer delay', () => {
    let { candidates, skipped } = collect(
      [
        'setTimeout(run, seconds * 1000)',
        'setTimeout(run, 60 * 1000)',
        "setTimeout(run, quick ? 1 : '4000')",
      ],
      [
        activate('first', 0, context => ({
          BinaryExpression(node) {
            let { right, left } = node
            let text = `${context.sourceCode.getText(left)} / ${context.sourceCode.getText(right)}`
            return [{ node, text }]
          },
        })),
        activate('second', 1, () => ({
          Literal(node) {
            return typeof node.value === 'string' ?
                [
                  { text: '1', node },
                  { text: "''", node },
                ]
              : []
          },
        })),
        activate('third', 2, () => ({
          ConditionalExpression(node) {
            return [{ text: '1', node }]
          },
        })),
        activate('fourth', 3, () => ({
          Literal(node) {
            return node.value === 1 ?
                [
                  { text: '1n', node },
                  { text: '(1)', node },
                  { text: '1); f(', node },
                ]
              : []
          },
        })),
      ],
      { skipped: true },
    )

    expect(
      candidates.map(candidate => [candidate.registered.id, candidate.text]),
    ).toStrictEqual([
      ['first', 'seconds / 1000'],
      ['third', '1'],
      ['fourth', '1n'],
      ['fourth', '(1); f()'],
      ['second', '1'],
    ])
    expect(
      skipped.map(candidate => [
        candidate.registered.id,
        candidate.rule,
        candidate.text,
      ]),
    ).toStrictEqual([
      ['first', 'timer-delay', '60 / 1000'],
      ['fourth', 'timer-delay', '(1)'],
      ['second', 'timer-delay', "''"],
    ])
    expect(skipped[0]!.reason).toBe('it only changes a timer delay')
  })

  it('lists a literal change its visitor skipped in a timer delay as a timer delay', () => {
    let { skipped } = collect(
      ['let n: number = 1', 'setTimeout(run, 100)'],
      [
        activate('first', 0, context => ({
          Literal(node) {
            let [declaration] = context.sourceCode.program
              .body as VariableDeclaration[]
            let { typeAnnotation } = declaration!.declarations[0]!.id as {
              typeAnnotation: Node
            }
            let note = { reason: 'Own.', rule: 'O11' } as const
            return [
              { skip: note, text: '2', node },
              { text: 'base', skip: note, node },
              { node: typeAnnotation, text: 'string', skip: note },
            ]
          },
        })),
      ],
      { skipped: true },
    )

    expect(skipped.map(candidate => candidate.rule)).toStrictEqual([
      'O11',
      'O11',
      'O11',
      'timer-delay',
      'O11',
      'O11',
    ])
  })

  it('reports a throwing create and runs the other mutators', () => {
    let { diagnostics, candidates } = collect(
      ['x = 1'],
      [
        activate('first', 0, () => {
          throw new Error('Broken.')
        }),
        activate('second', 1, () => ({
          Literal(node) {
            return [{ text: '2', node }]
          },
        })),
      ],
    )

    expect(diagnostics).toStrictEqual([
      {
        message: 'Mutator "first" failed while preparing the file: Broken.',
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: null,
        line: null,
      },
    ])
    expect(candidates).toHaveLength(1)
  })

  it('reports a throwing visitor at the visited node and goes on', () => {
    let { diagnostics, candidates } = collect(
      ['f(1)', 'g(b)'],
      [
        activate('first', 0, context => ({
          Identifier(node) {
            return [{ text: context.sourceCode.getText(node), node }]
          },
          Literal() {
            throw new Error('Bad literal.')
          },
        })),
      ],
    )

    expect(diagnostics).toStrictEqual([
      {
        message: 'Mutator "first" failed on Literal: Bad literal.',
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: 3,
        line: 1,
      },
    ])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'f',
      'g',
      'b',
    ])
  })

  it.each<[string, unknown, string]>([
    ['null', null, 'it threw a value without a message.'],
    ['a text', 'Bad literal.', 'Bad literal.'],
  ])('names the mutators that throw %s', (_title, thrown, message) => {
    let { diagnostics } = collect(
      ['f(1)'],
      [
        activate('first', 0, () => {
          throw thrown as Error
        }),
        activate('second', 1, () => ({
          Literal() {
            throw thrown as Error
          },
        })),
      ],
    )

    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual([
      `Mutator "first" failed while preparing the file: ${message}`,
      `Mutator "second" failed on Literal: ${message}`,
    ])
  })

  it('drops only the invalid replacement of a visit', () => {
    let { diagnostics, candidates } = collect(
      ['let x = 1', 'x = a + b'],
      [
        activate('first', 0, context => ({
          BinaryExpression(node) {
            let [declaration] = context.sourceCode.program.body
            return [
              { node: declaration as Node, text: '' },
              { text: 'a - b', node },
            ]
          },
        })),
      ],
    )

    expect(diagnostics).toStrictEqual([
      {
        message:
          'Mutator "first" cannot replace a VariableDeclaration node; replace an expression or a statement.',
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: 5,
        line: 2,
      },
    ])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual(['a - b'])
  })

  it.each([
    { skipped: false, count: 0 },
    { skipped: true, count: 1 },
  ])(
    'collects a skipped replacement only when asked ($skipped)',
    ({ skipped, count }) => {
      let result = collect(
        ['x = a + b'],
        [
          activate('first', 0, () => ({
            BinaryExpression(node) {
              return [
                { skip: { reason: 'Owned.', rule: 'O1' }, text: 'a', node },
                { text: 'a - b', node },
              ]
            },
          })),
        ],
        { skipped },
      )

      expect(result.candidates.map(candidate => candidate.emission)).toEqual([
        0,
      ])
      expect(result.skipped).toHaveLength(count)
    },
  )

  it('keeps the rule, reason and justifying mutant of a skipped replacement', () => {
    let { candidates, skipped } = collect(
      ['x = a + b'],
      [
        activate('first', 0, () => ({
          BinaryExpression(node) {
            return [
              {
                skip: {
                  by: { mutator: 'other', node: node.right },
                  reason: 'Owned.',
                  rule: 'O1',
                },
                text: 'a',
                node,
              },
              {
                skip: { reason: 'Noise.', heuristic: true, rule: 'O12' },
                text: 'b',
                node,
              },
            ]
          },
        })),
      ],
      { skipped: true },
    )

    expect(candidates).toStrictEqual([])
    expect(
      skipped.map(({ registered, ...candidate }) => ({
        ...candidate,
        mutator: registered.id,
      })),
    ).toStrictEqual([
      {
        by: { mutator: 'other', start: 8, id: null },
        kind: 'expression',
        category: 'owned',
        mutator: 'first',
        reason: 'Owned.',
        heuristic: false,
        emission: 0,
        rule: 'O1',
        text: 'a',
        start: 4,
        end: 9,
      },
      {
        kind: 'expression',
        category: 'owned',
        mutator: 'first',
        reason: 'Noise.',
        heuristic: true,
        rule: 'O12',
        emission: 1,
        text: 'b',
        by: null,
        start: 4,
        end: 9,
      },
    ])
  })

  it('lists the skip of a plugin mutator under a rule of its plugin, else under a built-in rule', () => {
    let { skipped } = collect(
      ['x = a + b', 'setTimeout(run, 100)'],
      [
        {
          ...activate('acme/swap', 0, () => ({
            BinaryExpression(node) {
              return [
                {
                  skip: { reason: 'It stays.', rule: 'same-sum' },
                  text: 'b + a',
                  node,
                },
                {
                  skip: {
                    reason: 'A guess.',
                    rule: 'same-sum',
                    heuristic: true,
                  },
                  text: 'a',
                  node,
                },
                {
                  skip: { rule: 'receiver-type', reason: 'Built in.' },
                  text: 'b',
                  node,
                },
                {
                  skip: { rule: 'timer-delay', reason: 'Own.' },
                  text: 'a * b',
                  node,
                },
              ]
            },
            Literal(node) {
              return [
                {
                  skip: { rule: 'timer-delay', reason: 'Own.' },
                  text: '200',
                  node,
                },
              ]
            },
          })),
          skipRules: new Map<string, RegisteredSkipRule>([
            [
              'timer-delay',
              { id: 'acme/timer-delay', category: 'owned', heuristic: false },
            ],
            [
              'same-sum',
              { category: 'equivalent', id: 'acme/same-sum', heuristic: false },
            ],
          ]),
        },
      ],
      { skipped: true },
    )

    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.category,
        candidate.heuristic,
        candidate.reason,
      ]),
    ).toStrictEqual([
      ['acme/same-sum', 'equivalent', false, 'It stays.'],
      ['acme/same-sum', 'equivalent', true, 'A guess.'],
      ['receiver-type', 'noise', true, 'Built in.'],
      ['acme/timer-delay', 'owned', false, 'Own.'],
      ['timer-delay', 'noise', true, 'it only changes a timer delay'],
    ])
  })

  it.each([false, true])(
    'reports a skip with an unknown rule as a mutator error and drops it (skipped %s)',
    skipped => {
      let result = collect(
        ['x = a + b', 'setTimeout(run, 100)'],
        [
          activate('first', 0, () => ({
            BinaryExpression(node) {
              return [
                {
                  skip: { rule: 'receiver-types', reason: 'Typo.' },
                  text: 'a',
                  node,
                },
                { skip: { reason: 'Far.', rule: 'zzz' }, text: 'b', node },
              ]
            },
          })),
          {
            ...activate('acme/swap', 1, () => ({
              BinaryExpression(node) {
                return [
                  {
                    skip: { rule: 'same-sums', reason: 'Typo.' },
                    text: 'b + a',
                    node,
                  },
                  {
                    skip: { reason: 'Far.', rule: 'zzz' },
                    node: node.right,
                    text: 'c',
                  },
                  {
                    skip: { rule: 'acme/same-sum', reason: 'Full id.' },
                    text: 'b',
                    node,
                  },
                  { skip: true as never, text: 'b', node },
                  { text: 'a - b', node },
                ]
              },
              Literal(node) {
                return [
                  {
                    skip: { rule: 'slow-timer', reason: 'Late.' },
                    text: '200',
                    node,
                  },
                ]
              },
            })),
            skipRules: new Map<string, RegisteredSkipRule>([
              [
                'same-sum',
                {
                  category: 'equivalent',
                  id: 'acme/same-sum',
                  heuristic: false,
                },
              ],
            ]),
          },
        ],
        { skipped },
      )

      expect(result.diagnostics).toStrictEqual([
        ...[
          'Mutator "first" returned a skip with the unknown rule "receiver-types". Did you mean "receiver-type"?',
          'Mutator "first" returned a skip with the unknown rule "zzz".',
          'Mutator "acme/swap" returned a skip with the unknown rule "same-sums". Did you mean "same-sum"?',
          'Mutator "acme/swap" returned a skip with the unknown rule "zzz". Declare it in the skipRules of its plugin.',
          'Mutator "acme/swap" returned a skip with the unknown rule "acme/same-sum". Did you mean "same-sum"?',
          'Mutator "acme/swap" returned a skip whose rule is not a string.',
        ].map(message => ({
          code: 'mutator-error',
          file: 'example.ts',
          severity: 'error',
          column: 5,
          line: 1,
          message,
        })),
        {
          message:
            'Mutator "acme/swap" returned a skip with the unknown rule "slow-timer". Declare it in the skipRules of its plugin.',
          code: 'mutator-error',
          file: 'example.ts',
          severity: 'error',
          column: 17,
          line: 2,
        },
      ])
      expect(result.candidates.map(candidate => candidate.text)).toStrictEqual([
        'a - b',
      ])
      expect(result.skipped).toStrictEqual([])
    },
  )

  it.each([false, true])(
    'reports a skip whose by is not a mutator and a node as a mutator error and drops it (skipped %s)',
    skipped => {
      let result = collect(
        ['x = a + b'],
        [
          activate('acme/swap', 0, () => ({
            BinaryExpression(node) {
              let rule = 'receiver-type'
              return [
                {
                  skip: { by: { node } as never, reason: 'No id.', rule },
                  text: 'a',
                  node,
                },
                {
                  skip: {
                    by: { mutator: './swap' } as never,
                    reason: '',
                    rule,
                  },
                  text: 'b',
                  node,
                },
                {
                  skip: { by: 'acme/swap' as never, reason: 'Text.', rule },
                  text: 'c',
                  node,
                },
                {
                  skip: { by: { mutator: './swap', node }, reason: '', rule },
                  text: 'd',
                  node,
                },
                { skip: { reason: 'None.', by: null, rule }, text: 'e', node },
                { text: 'a - b', node },
              ]
            },
          })),
        ],
        { skipped },
      )

      expect(
        result.diagnostics.map(diagnostic => [
          diagnostic.code,
          diagnostic.message,
        ]),
      ).toStrictEqual(
        Array.from({ length: 3 }, () => [
          'mutator-error',
          'Mutator "acme/swap" returned a skip whose by is not { mutator, node }.',
        ]),
      )
      expect(result.candidates.map(candidate => candidate.text)).toStrictEqual([
        'a - b',
      ])
      expect(
        result.skipped.map(candidate => [candidate.text, candidate.by]),
      ).toStrictEqual(
        skipped ?
          [
            ['d', { mutator: 'acme/swap', start: 4, id: null }],
            ['e', null],
          ]
        : [],
      )
    },
  )

  it('reports an empty text for anything but an element, a member or an argument', () => {
    let { diagnostics, candidates, skipped } = collect(
      ['x = a + b', 'run()'],
      [
        activate('first', 0, () => ({
          BinaryExpression: node => [{ node: node.right, text: '' }],
          ExpressionStatement: node => [{ text: '', node }],
        })),
      ],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.kind)).toStrictEqual([
      'block',
      'block',
    ])
    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual([
      'Mutator "first" returned an empty text for an Identifier node; only a JSX attribute or child, an element of an array literal, a member of an object literal or an argument of a call or `new` is removed with an empty text.',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([['invalid-target', '']])
  })

  it.each([
    ['x = -a', 'a UnaryExpression'],
    ['x = i++', 'an UpdateExpression'],
    ['x = [a]', 'an ArrayExpression'],
  ])('names the node of an empty text in %s as %s', (code, words) => {
    let { diagnostics } = collect(
      [code],
      [
        activate('first', 0, () => ({
          AssignmentExpression: node => [{ node: node.right, text: '' }],
        })),
      ],
    )

    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual([
      `Mutator "first" returned an empty text for ${words} node; only a JSX attribute or child, an element of an array literal, a member of an object literal or an argument of a call or \`new\` is removed with an empty text.`,
    ])
  })

  it.each<{
    message: string | null
    count: number
    text: string
    rule: string
    id: string
  }>([
    {
      message:
        'Mutator "acme/jsx" returned a text that does not parse as an expression inside parentheses in place of its node.',
      rule: 'invalid-target',
      text: '</p><p>',
      id: 'acme/jsx',
      count: 2,
    },
    {
      message:
        'Mutator "acme/jsx" returned a text that does not parse as JSX children in place of a JSX child.',
      rule: 'invalid-target',
      text: '</p><p>',
      id: 'acme/jsx',
      count: 9,
    },
    {
      message:
        'Mutator "acme/jsx" returned a text that does not parse as JSX children in place of a JSX child.',
      rule: 'invalid-target',
      id: 'acme/jsx',
      text: '{',
      count: 9,
    },
    {
      rule: 'literal-copies',
      id: 'acme/jsx',
      message: null,
      text: 'Good',
      count: 9,
    },
    {
      rule: 'literal-copies',
      text: '</p><p>',
      message: null,
      id: 'first',
      count: 9,
    },
  ])(
    'checks the text that $id writes for a child of a parent with $count children: $text',
    ({ message, count, text, rule, id }) => {
      let items = Array.from(
        { length: count - 1 },
        (_, index) => `<i>${index}</i>`,
      )
      let { diagnostics, candidates, skipped } = collect(
        [`x = <p>${items.join('')}Bad</p>`],
        [
          activate(id, 0, () => ({
            JSXText: node => (node.value === 'Bad' ? [{ text, node }] : []),
          })),
        ],
        { file: 'example.jsx', skipped: true },
      )

      expect(candidates).toStrictEqual([])
      expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual(
        message === null ? [] : [message],
      )
      expect(skipped.map(candidate => candidate.rule)).toStrictEqual([rule])
    },
  )

  it('reports an empty text for an argument outside the runtime code as a node there', () => {
    let { diagnostics } = collect(
      ['@track(a, b)', 'class A {}'],
      [
        activate('first', 0, () => ({
          ClassDeclaration: node =>
            node.decorators.map(decorator => ({
              node: (decorator.expression as CallExpression).arguments[0]!,
              text: '',
            })),
        })),
      ],
    )

    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual([
      'Mutator "first" returned a replacement for a node outside the runtime code of the file.',
    ])
  })

  it('hosts a quoted JSX attribute value only where braces keep its meaning', () => {
    let source =
      'x = <button disabled="disabled" class="a  b" onclick="save()" title="Save" />'
    let { diagnostics, candidates } = collect(
      [source],
      [
        activate('first', 0, () => ({
          Literal: node => [{ text: '""', node }],
        })),
      ],
      { file: 'example.tsx' },
    )

    expect(
      candidates.map(candidate => source.slice(candidate.start, candidate.end)),
    ).toStrictEqual(['"Save"'])
    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual(
      Array.from(
        { length: 3 },
        () =>
          'Mutator "first" cannot replace a Literal node in a position where Mootant cannot switch a mutant on.',
      ),
    )
  })

  it.each(['first', 'acme/first'])(
    'hosts a name or a member that %s leaves where the code around it reads a reference around that code',
    id => {
      let code = '[(a || b)(c), (a || b)`c`, typeof (a || b), f(a || b)]'
      let { diagnostics, candidates } = collect(
        [code],
        [
          activate(id, 0, () => ({
            LogicalExpression: node =>
              ['o.m', 'o', 'o()'].map(text => ({ text, node })),
          })),
        ],
      )

      expect(diagnostics).toStrictEqual([])
      expect(
        candidates.map(candidate => {
          let host = 'host' in candidate ? candidate.host : null
          return [
            code.slice(candidate.start, candidate.end),
            candidate.text,
            host && code.slice(host.start, host.end),
          ]
        }),
      ).toStrictEqual([
        ['a || b', 'o.m', '(a || b)(c)'],
        ['a || b', 'o', '(a || b)(c)'],
        ['a || b', 'o()', null],
        ['a || b', 'o.m', '(a || b)`c`'],
        ['a || b', 'o', '(a || b)`c`'],
        ['a || b', 'o()', null],
        ['a || b', 'o.m', null],
        ['a || b', 'o', 'typeof (a || b)'],
        ['a || b', 'o()', null],
        ['a || b', 'o.m', null],
        ['a || b', 'o', null],
        ['a || b', 'o()', null],
      ])
    },
  )

  it('lists an invalid replacement and a loop-advance value as skipped', () => {
    let { skipped } = collect(
      ['let x = 1', 'while (!done) {', '  done = check()', '}'],
      [
        activate('first', 0, context => ({
          CallExpression(node) {
            let [declaration] = context.sourceCode.program.body
            return [
              { node: declaration as Node, text: '' },
              { text: 'true', node },
            ]
          },
        })),
      ],
      { skipped: true },
    )

    expect(
      skipped.map(candidate => [candidate.rule, candidate.reason]),
    ).toStrictEqual([
      [
        'invalid-target',
        'the mutator cannot replace a VariableDeclaration node; replace an expression or a statement',
      ],
      [
        'loop-advance',
        'it changes the value that advances a loop, so it may keep the loop running forever',
      ],
    ])
  })

  it('gives a candidate the countsForSolitary that its replacement gives', () => {
    let { candidates } = collect(
      ['x = a + b'],
      [
        activate('acme/sum', 0, () => ({
          BinaryExpression: node => [
            { countsForSolitary: false, text: 'a - b', node },
            { countsForSolitary: true, text: 'a * b', node },
            { text: 'a / b', node },
          ],
        })),
      ],
    )

    expect(
      candidates.map(candidate => [
        candidate.text,
        'countsForSolitary' in candidate ? candidate.countsForSolitary : null,
      ]),
    ).toStrictEqual([
      ['a - b', false],
      ['a * b', true],
      ['a / b', null],
    ])
  })

  it('reports a countsForSolitary that is not true or false as a mutator error', () => {
    let { diagnostics, candidates, skipped } = collect(
      ['x = a + b'],
      [
        activate('acme/sum', 0, () => ({
          BinaryExpression: node => [
            { countsForSolitary: 'false' as never, text: 'a - b', node },
            { countsForSolitary: null as never, text: 'a * b', node },
            { countsForSolitary: undefined, text: 'a / b', node },
          ],
        })),
      ],
      { skipped: true },
    )
    let violation =
      'returned a replacement whose countsForSolitary is not true or false'

    expect(candidates.map(candidate => candidate.text)).toStrictEqual(['a / b'])
    expect(diagnostics.map(diagnostic => diagnostic.message)).toStrictEqual([
      `Mutator "acme/sum" ${violation}.`,
      `Mutator "acme/sum" ${violation}.`,
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.text,
        candidate.reason,
      ]),
    ).toStrictEqual([
      ['invalid-target', 'a - b', `the mutator ${violation}`],
      ['invalid-target', 'a * b', `the mutator ${violation}`],
    ])
  })

  it('drops a text of a plugin mutator that does not parse and keeps the rest of the visit', () => {
    let { diagnostics, candidates } = collect(
      ['function add(a, b) {', '  return a + b', '}', 'let x = f(a + b)'],
      [
        activate('acme/broken', 0, () => ({
          BinaryExpression: node => [
            { text: 'a +', node },
            { text: 'a - b', node },
          ],
        })),
      ],
    )
    let message =
      'Mutator "acme/broken" returned a text that does not parse as an expression inside parentheses in place of its node.'

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'a - b',
      'a - b',
    ])
    expect(diagnostics).toStrictEqual([
      {
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: 10,
        line: 2,
        message,
      },
      {
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: 11,
        line: 4,
        message,
      },
    ])
  })

  it('lists a text of a plugin mutator that does not parse as skipped', () => {
    let { candidates, skipped } = collect(
      ['x = a + b'],
      [
        activate('acme/broken', 0, () => ({
          BinaryExpression: node => [{ text: 'a +', node }],
        })),
      ],
      { skipped: true },
    )

    expect(candidates).toStrictEqual([])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.text,
        candidate.reason,
      ]),
    ).toStrictEqual([
      [
        'invalid-target',
        '(a +)',
        'the mutator returned a text that does not parse as an expression inside parentheses in place of its node',
      ],
    ])
  })

  it('keeps a text of a plugin mutator that parses only where it stands', () => {
    let { diagnostics, candidates } = collect(
      [
        'class Counter {',
        '  #count = 0',
        '  async next(a) {',
        '    return this.#count + a',
        '  }',
        '}',
      ],
      [
        activate('acme/count', 0, () => ({
          BinaryExpression: node => [
            { text: 'this.#count - 1', node },
            { text: 'await a', node },
          ],
        })),
      ],
    )

    expect(diagnostics).toStrictEqual([])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'this.#count - 1',
      'await a',
    ])
  })

  it('checks the text of a plugin mutator as it returned it, before parentheses', () => {
    let { diagnostics, candidates } = collect(
      ['let y = 2 * x', 'let z = f(x)'],
      [
        activate('acme/broken', 0, () => ({
          Identifier: node =>
            node.name === 'x' ?
              [
                { text: 'a) + (b', node },
                { text: 'a) // note', node },
                { text: '<span />', node },
                { text: 'a + b', node },
              ]
            : [],
        })),
      ],
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '(a + b)',
      'a + b',
    ])
    expect(
      diagnostics.map(diagnostic => [diagnostic.line, diagnostic.column]),
    ).toStrictEqual([
      [1, 13],
      [1, 13],
      [1, 13],
      [2, 11],
      [2, 11],
      [2, 11],
    ])
  })

  it('reads the text of a plugin mutator in the language and the function where it stands', () => {
    let jsx = collect(
      ['let y = f(x)'],
      [
        activate('acme/jsx', 0, () => ({
          Identifier: node =>
            node.name === 'x' ? [{ text: '<span />', node }] : [],
        })),
      ],
      { file: 'example.tsx' },
    )
    let generator = collect(
      ['function* f(await) {', '  return 0', '}'],
      [
        activate('acme/yield', 0, () => ({
          Literal: node => [
            { text: 'yield await', node },
            { text: 'await a', node },
          ],
        })),
      ],
      { file: 'example.cjs' },
    )

    expect(jsx.diagnostics).toStrictEqual([])
    expect(jsx.candidates.map(candidate => candidate.text)).toStrictEqual([
      '<span />',
    ])
    expect(generator.candidates.map(candidate => candidate.text)).toStrictEqual(
      ['yield await'],
    )
    expect(
      generator.diagnostics.map(diagnostic => diagnostic.message),
    ).toStrictEqual([
      'Mutator "acme/yield" returned a text that does not parse as an expression inside parentheses in place of its node.',
    ])
  })

  it('checks a statement text of a plugin mutator as a statement list', () => {
    let { diagnostics, candidates } = collect(
      ['function f(a, b) {', '  if (a) b()', '  while (a) b()', '}'],
      [
        activate('acme/statement', 0, () => ({
          IfStatement: node => [
            { text: 'if (a {', node },
            { text: 'return b', node },
          ],
          WhileStatement: node => [{ node: node.body, text: 'break' }],
        })),
      ],
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'return b',
      'break',
    ])
    expect(diagnostics).toStrictEqual([
      {
        message:
          'Mutator "acme/statement" returned a text that does not parse as a statement list inside braces in place of its node.',
        code: 'mutator-error',
        file: 'example.ts',
        severity: 'error',
        column: 3,
        line: 2,
      },
    ])
  })

  it('groups the text of a plugin mutator as it groups the text of a built-in one', () => {
    let create: Mutator['create'] = () => ({
      BinaryExpression: node =>
        node.operator === '&' ? [{ text: 'b | c', node }] : [],
      ArrayExpression: node => [{ text: '[]', node }],
    })
    let { candidates } = collect(
      ['useEffect(connect, [roomId])', 'x = a ^ b & c'],
      [activate('first', 0, create), activate('acme/first', 1, create)],
    )

    expect(
      candidates.map(candidate => [candidate.registered.id, candidate.text]),
    ).toStrictEqual([
      ['first', '[]'],
      ['acme/first', '[]'],
      ['first', '(b | c)'],
      ['acme/first', '(b | c)'],
    ])
  })

  it('lists a replacement that would move a rune call as skipped', () => {
    let lines = [
      'class Box {',
      '  constructor() {',
      '    this.count = $state(0)',
      '    this.log = []',
      '  }',
      '}',
    ]
    let mutator = activate('first', 0, () => ({
      ExpressionStatement: node => [{ text: ';', node }],
    }))
    let { diagnostics, candidates, skipped } = collect(lines, [mutator], {
      file: 'box.svelte.js',
      skipped: true,
    })

    expect(candidates.map(candidate => candidate.start)).toStrictEqual([61])
    expect(diagnostics).toStrictEqual([])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.start,
        candidate.reason,
      ]),
    ).toStrictEqual([
      [
        'compiler-macro',
        34,
        'it would move a Svelte rune call out of the place the compiler accepts it in',
      ],
    ])
    expect(
      collect(lines, [mutator], { file: 'box.js' }).candidates,
    ).toHaveLength(2)
  })

  it.each<[string, string, string[]]>([
    [
      'example.ts',
      'x = [a < b, x + 1, c > (d)]',
      ['a < b, x + 1, ', '(a < b), '],
    ],
    [
      'example.ts',
      'x = [...a < b, x + 1, c > (d)]',
      ['a < b, x + 1, ', '(a < b), '],
    ],
    ['example.js', 'x = [a < b, x + 1, c > (d)]', ['x + 1, ', '']],
  ])(
    'puts parentheses around the elements before a narrowed removal that TypeScript would join with the elements after it in %s: %s',
    (file, source, written) => {
      let { candidates } = collect(
        [source],
        [activate('first', 0, () => ({ ArrayExpression: removeAll }))],
        { file },
      )
      let [, middle] = candidates

      expect(candidates).toHaveLength(3)
      expect([
        middle!.kind,
        source.slice(middle!.start, middle!.end),
        middle!.text,
        source.slice(middle!.focus!.start, middle!.focus!.end),
      ]).toStrictEqual(['element', ...written, 'x + 1'])
    },
  )

  it('fits a narrowed removal with parentheses into the template code around it', () => {
    let { candidates, skipped } = collect(
      ['x = [a < b, x + 1, c > (d)]'],
      [activate('first', 0, () => ({ ArrayExpression: removeAll }))],
      {
        expressions: [{ delimiter: '}}', wrap: 'value', start: 4, end: 27 }],
        skipped: true,
      },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '',
      '(a < b), ',
      '',
    ])
    expect(skipped).toStrictEqual([])
  })

  it('removes an element or a member with the comma next to it', () => {
    let { diagnostics, candidates } = collect(
      ['x = [a, b]', 'y = { c, get d() { return 1 } }'],
      [
        activate('first', 0, () => ({
          ObjectExpression: removeAll,
          ArrayExpression: removeAll,
        })),
      ],
    )

    expect(diagnostics).toStrictEqual([])
    expect(
      candidates.map(candidate => ({
        list: 'list' in candidate ? candidate.list : null,
        focus: candidate.focus ?? null,
        solitary: candidate.solitary,
        start: candidate.start,
        kind: candidate.kind,
        text: candidate.text,
        end: candidate.end,
      })),
    ).toStrictEqual([
      {
        focus: { text: '', start: 5, end: 6 },
        solitary: [{ start: 5, end: 6 }],
        list: { start: 4, end: 10 },
        kind: 'element',
        text: '',
        start: 5,
        end: 8,
      },
      {
        focus: { text: '', start: 8, end: 9 },
        solitary: [{ start: 8, end: 9 }],
        list: { start: 4, end: 10 },
        kind: 'element',
        text: '',
        start: 6,
        end: 9,
      },
      {
        focus: { start: 17, text: '', end: 18 },
        solitary: [{ start: 17, end: 18 }],
        list: { start: 15, end: 42 },
        kind: 'property',
        start: 17,
        text: '',
        end: 20,
      },
      {
        solitary: [{ start: 20, end: 40 }],
        kind: 'expression',
        text: '{ c }',
        focus: null,
        list: null,
        start: 15,
        end: 42,
      },
    ])
  })

  it('removes an argument with the comma next to it, in place of its call', () => {
    let lines = [
      'useEffect(connect, [roomId])',
      'x = new Foo(a)',
      'f(...a, b,)',
      'g<T>((a), /* b */ b)',
    ]
    let code = lines.join('\n')
    let { diagnostics, candidates } = collect(lines, [
      activate('acme/arguments', 0, () => ({
        CallExpression: removeArguments,
        NewExpression: removeArguments,
      })),
    ])

    expect(diagnostics).toStrictEqual([])
    expect(
      candidates.map(candidate => [
        candidate.kind,
        code.slice(candidate.start, candidate.end),
        candidate.text,
        code.slice(candidate.focus!.start, candidate.focus!.end),
        candidate.focus!.text,
      ]),
    ).toStrictEqual([
      [
        'expression',
        'useEffect(connect, [roomId])',
        'useEffect([roomId])',
        'connect',
        '',
      ],
      [
        'expression',
        'useEffect(connect, [roomId])',
        'useEffect(connect)',
        '[roomId]',
        '',
      ],
      ['expression', 'new Foo(a)', 'new Foo()', 'a', ''],
      ['expression', 'f(...a, b,)', 'f(b,)', '...a', ''],
      ['expression', 'f(...a, b,)', 'f(...a,)', 'b', ''],
      ['expression', 'g<T>((a), /* b */ b)', 'g<T>(b)', '(a)', ''],
      ['expression', 'g<T>((a), /* b */ b)', 'g<T>((a))', 'b', ''],
    ])
  })

  it('removes an argument of a call that an optional link can skip in place of its chain', () => {
    let lines = [
      'x = f?.(a, b)',
      'y = a?.b(c, d).e',
      'z = (a?.b(c, d)).e',
      'w = f(a)?.b',
    ]
    let code = lines.join('\n')
    let { diagnostics, candidates } = collect(lines, [
      activate('acme/arguments', 0, () => ({
        CallExpression: removeArguments,
      })),
    ])

    expect(diagnostics).toStrictEqual([])
    expect(
      candidates.map(candidate => [
        code.slice(candidate.start, candidate.end),
        candidate.text,
        code.slice(candidate.focus!.start, candidate.focus!.end),
      ]),
    ).toStrictEqual([
      ['f?.(a, b)', 'f?.(b)', 'a'],
      ['f?.(a, b)', 'f?.(a)', 'b'],
      ['a?.b(c, d).e', 'a?.b(d).e', 'c'],
      ['a?.b(c, d).e', 'a?.b(c).e', 'd'],
      ['a?.b(c, d)', 'a?.b(d)', 'c'],
      ['a?.b(c, d)', 'a?.b(c)', 'd'],
      ['f(a)', 'f()', 'a'],
    ])
  })

  it('keeps the arguments around a removed one apart, which TypeScript would read as type arguments', () => {
    let { candidates } = collect(
      ['f(a < b, x + 1, c > (d))'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'f(x + 1, c > (d))',
      'f((a < b), c > (d))',
      'f(a < b, x + 1)',
    ])
  })

  it('skips the removal of a number timer delay as noise', () => {
    let { candidates, skipped } = collect(
      ['setTimeout(run, 1000)', 'setTimeout(run, delay)'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'setTimeout(1000)',
      'setTimeout(delay)',
      'setTimeout(run)',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([['timer-delay', 'setTimeout(run)']])
  })

  it('removes a string timer delay that a promise timer rejects, and skips one that a callback timer reads as a number', () => {
    let { candidates, skipped } = collect(
      [
        "import { setTimeout as sleep } from 'node:timers/promises'",
        "sleep('10')",
        'sleep(10)',
        "setTimeout(run, '10')",
        "setInterval(run, '1' + '0')",
      ],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'sleep()',
      "setTimeout('10')",
      "setInterval('1' + '0')",
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([
      ['timer-delay', 'sleep()'],
      ['timer-delay', 'setTimeout(run)'],
      ['timer-delay', 'setInterval(run)'],
    ])
  })

  it('removes a literal-only timer delay that an argument follows, since the argument takes its place', () => {
    let { candidates, skipped } = collect(
      ['setTimeout(resolve, 1000, value)'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'setTimeout(1000, value)',
      'setTimeout(resolve, value)',
      'setTimeout(resolve, 1000)',
    ])
    expect(skipped).toStrictEqual([])
  })

  it('skips the removal of an argument of a call the switch cannot wrap where it stands without a mutator error', () => {
    let { diagnostics, candidates, skipped } = collect(
      ['delete f(a)', 'x = (a?.b(c))(d)'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { skipped: true },
    )
    let reason =
      'the mutant switch cannot wrap the call the argument is removed from where it stands'

    expect(diagnostics).toStrictEqual([])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '(a?.b(c))()',
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.text,
        candidate.reason,
      ]),
    ).toStrictEqual([
      ['invalid-target', 'f()', reason],
      ['invalid-target', 'a?.b()', reason],
    ])
  })

  it('skips the removal of an argument of a super call without a mutator error', () => {
    let { diagnostics, candidates, skipped } = collect(
      [
        'class A extends B {',
        '  constructor(a, b) {',
        '    super(a, b)',
        '    super.save(a)',
        '  }',
        '}',
      ],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { skipped: true },
    )
    let reason =
      'the mutant switch cannot wrap a super call: compilers would initialize fields before it'

    expect(diagnostics).toStrictEqual([])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'super.save()',
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.text,
        candidate.reason,
      ]),
    ).toStrictEqual([
      ['invalid-target', 'super(b)', reason],
      ['invalid-target', 'super(a)', reason],
    ])
  })

  it('lists the removal of an argument of a rune call as skipped', () => {
    let { candidates, skipped } = collect(
      ['let count = $state(0)', 'let label = format(count, 2)'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { file: 'count.svelte.js', skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'format(2)',
      'format(count)',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([['compiler-macro', '$state()']])
  })

  it('lists the removal of an argument of a rune that the compiler checks as written as skipped', () => {
    let { candidates, skipped } = collect(
      [
        '$effect(() => sync(a))',
        '$inspect(a, b)',
        '$inspect(a).with(log)',
        'let snapshot = $state.snapshot(a)',
        'let stop = $effect.root(() => {})',
        'let label = format(a, 2)',
      ],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { file: 'store.svelte.js', skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      'sync()',
      'format(2)',
      'format(a)',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([
      ['compiler-macro', '$effect()'],
      ['compiler-macro', '$inspect(b)'],
      ['compiler-macro', '$inspect(a)'],
      ['compiler-macro', '$inspect(a).with()'],
      ['compiler-macro', '$inspect()'],
      ['compiler-macro', '$state.snapshot()'],
      ['compiler-macro', '$effect.root()'],
    ])
  })

  it('removes the statement of a rune call that the compiler checks where it stands', () => {
    let { candidates, skipped } = collect(
      ['$effect(sync)', '$effect.pre(sync);', '$inspect(a).with(log)'],
      [
        activate('acme/statements', 0, () => ({
          ExpressionStatement: node => [{ text: ';', node }],
        })),
      ],
      { file: 'store.svelte.js', skipped: true },
    )

    expect(
      candidates.map(candidate => [candidate.kind, candidate.text]),
    ).toStrictEqual([
      ['block', ';'],
      ['block', ';'],
      ['block', ';'],
    ])
    expect(skipped).toStrictEqual([])
  })

  it('replaces a call of a rune that the compiler checks by its number of arguments', () => {
    let lines = [
      '$effect(sync)',
      'let snapshot = $state.snapshot(a)',
      'let stop = $effect.root(() => {})',
      'let eager = $state.eager(a)',
    ]
    let source = lines.join('\n')
    let { candidates, skipped } = collect(
      lines,
      [
        activate('acme/calls', 0, () => ({
          CallExpression: node => [{ text: 'undefined', node }],
        })),
      ],
      { file: 'store.svelte.js', skipped: true },
    )

    expect(
      candidates.map(candidate => source.slice(candidate.start, candidate.end)),
    ).toStrictEqual([
      '$state.snapshot(a)',
      '$effect.root(() => {})',
      '$state.eager(a)',
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        source.slice(candidate.start, candidate.end),
      ]),
    ).toStrictEqual([['compiler-macro', '$effect(sync)']])
  })

  it('pins a rune call that the compiler reads through parentheses, a type or a declaration that it strips', () => {
    let { candidates, skipped } = collect(
      [
        'declare function $state<T>(value: T): T',
        'let count = $state(0);',
        '($inspect(count)).with(log);',
        '$inspect(count)!.with(log)',
      ],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { file: 'store.svelte.ts', skipped: true },
    )

    expect(candidates).toStrictEqual([])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([
      ['compiler-macro', '$state()'],
      ['compiler-macro', '($inspect(count)).with()'],
      ['compiler-macro', '$inspect()'],
      ['compiler-macro', '$inspect(count)!.with()'],
      ['compiler-macro', '$inspect()'],
    ])
  })

  it('pins a rune call that must stand as a statement within the types around it', () => {
    let lines = [
      '$effect(sync) as void;',
      '($inspect(a) as Inspect).with(log) as void;',
      'track(sync) as void;',
    ]
    let source = lines.join('\n')
    let { candidates, skipped } = collect(
      lines,
      [
        activate('acme/types', 0, () => ({
          TSAsExpression: node => [{ text: 'undefined', node }],
        })),
      ],
      { file: 'store.svelte.ts', skipped: true },
    )

    expect(
      candidates.map(candidate => source.slice(candidate.start, candidate.end)),
    ).toStrictEqual(['track(sync) as void'])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        source.slice(candidate.start, candidate.end),
      ]),
    ).toStrictEqual([
      ['compiler-macro', '$effect(sync) as void'],
      ['compiler-macro', '($inspect(a) as Inspect).with(log) as void'],
      ['compiler-macro', '$inspect(a) as Inspect'],
    ])
  })

  it('pins the name of a rune to the call that the compiler requires it in', () => {
    let lines = [
      '$effect(sync)',
      'let copy = ($state).snapshot(count)',
      'let other = track(sync)',
    ]
    let source = lines.join('\n')
    let { candidates, skipped } = collect(
      lines,
      [
        activate('acme/names', 0, () => ({
          Identifier: node =>
            ['$effect', '$state', 'track'].includes(node.name) ?
              [{ text: 'watch', node }]
            : [],
        })),
      ],
      { file: 'store.svelte.js', skipped: true },
    )

    expect(
      candidates.map(candidate => source.slice(candidate.start, candidate.end)),
    ).toStrictEqual(['track'])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        source.slice(candidate.start, candidate.end),
      ]),
    ).toStrictEqual([
      ['compiler-macro', '$effect'],
      ['compiler-macro', '$state'],
    ])
  })

  it('removes an argument of a call of a name that a block of a template declares', () => {
    let { candidates, skipped } = collect(
      ['$effect(1, 2);', '$state.snapshot(a)'],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      {
        expressions: [
          { declared: ['$effect'], wrap: 'value', start: 0, end: 13 },
          { wrap: 'value', start: 15, end: 33 },
        ],
        file: 'store.svelte.js',
        skipped: true,
      },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '$effect(2)',
      '$effect(1)',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.text]),
    ).toStrictEqual([['compiler-macro', '$state.snapshot()']])
  })

  it('pins no call of a name that the code declares, as the compiler reads it as a plain call', () => {
    let { candidates, skipped } = collect(
      [
        'function watch($effect, $state, $inspect) {',
        '  $effect(sync)',
        '  let count = $state(0)',
        '  $inspect(a).with(log)',
        '}',
      ],
      [
        activate('acme/arguments', 0, () => ({
          CallExpression: removeArguments,
        })),
      ],
      { file: 'store.svelte.js', skipped: true },
    )

    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '$effect()',
      '$state()',
      '$inspect(a).with()',
      '$inspect()',
    ])
    expect(skipped).toStrictEqual([])
  })

  it('replaces the whole literal for up to eight removals of one literal', () => {
    let getters = Array.from(
      { length: 8 },
      (_, index) => `get g${index}() { return ${index} }`,
    )
    let { candidates, skipped } = collect(
      [`x = { a: 1, ${getters.join(', ')} }`],
      [activate('first', 0, () => ({ ObjectExpression: removeAll }))],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.kind)).toStrictEqual([
      'property',
      ...getters.map(() => 'expression'),
    ])
    expect(skipped).toStrictEqual([])
  })

  it('skips every removal that replaces a literal with more than eight of them', () => {
    let lines = [
      `x = { a: 1, ${Array.from({ length: 9 }, (_, index) => `get g${index}() {}`).join(', ')} }`,
    ]
    let { candidates, skipped } = collect(
      lines,
      [activate('first', 0, () => ({ ObjectExpression: removeAll }))],
      { skipped: true },
    )

    expect(candidates.map(candidate => candidate.kind)).toStrictEqual([
      'property',
    ])
    expect(skipped).toHaveLength(9)
    expect(skipped[0]).toMatchObject({
      reason:
        'removing it takes a copy of the whole literal, which Mootant does not make for a literal with more than 8 such members',
      focus: { start: 12, text: '', end: 23 },
      rule: 'literal-copies',
      kind: 'property',
      start: 12,
      text: '',
      end: 25,
    })
  })

  it('names the elements of an array whose removals each take a copy', () => {
    let { skipped } = collect(
      [
        `x = [, ${Array.from({ length: 9 }, (_, index) => `e${index}`).join(', ')}]`,
      ],
      [activate('first', 0, () => ({ ArrayExpression: removeAll }))],
      { skipped: true },
    )

    expect(
      skipped.map(candidate => [candidate.rule, candidate.reason]),
    ).toContainEqual([
      'literal-copies',
      'removing it takes a copy of the whole literal, which Mootant does not make for a literal with more than 8 such elements',
    ])
  })

  it('keeps the skip of the mutator for a removal without a copy', () => {
    let lines = [
      `x = { ${Array.from({ length: 9 }, (_, index) => `get g${index}() {}`).join(', ')} }`,
    ]
    let { candidates, skipped } = collect(
      lines,
      [
        activate('first', 0, () => ({
          ObjectExpression: node =>
            removeAll(node).map(replacement => ({
              ...replacement,
              skip: { reason: 'it is the default', rule: 'default-option' },
            })),
        })),
      ],
      { skipped: true },
    )

    expect(candidates).toStrictEqual([])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.kind,
        candidate.text,
      ]),
    ).toStrictEqual(
      Array.from({ length: 9 }, () => ['default-option', 'property', '']),
    )
  })

  it.each([
    {
      lines: [
        'x = [',
        '  a,',
        '  // mootant-ignore-next-line first',
        '  b',
        ']',
      ],
      ignored: [false, true],
    },
    {
      lines: [
        'x = {',
        '  a,',
        '  // mootant-ignore-next-line first',
        '  b: 1,',
        '}',
      ],
      ignored: [false, true],
    },
    {
      lines: [
        '// mootant-ignore-next-line first',
        'x = [',
        '  a,',
        '  b,',
        ']',
      ],
      ignored: [false, false],
    },
    {
      lines: [
        '// mootant-ignore-next-line first',
        'x = {',
        '  a,',
        '  get b() { return 1 },',
        '}',
      ],
      ignored: [false, true],
    },
  ])(
    'looks up the ignore directives of a removal at its element, or at a replaced literal, in $lines',
    ({ ignored, lines }) => {
      let { candidates } = collect(lines, [
        activate('first', 0, () => ({
          ObjectExpression: removeAll,
          ArrayExpression: removeAll,
        })),
      ])

      expect(
        candidates.map(candidate => candidate.ignoreRule !== null),
      ).toStrictEqual(ignored)
    },
  )

  it.each([
    {
      lines: [
        'f(',
        '  a,',
        '  // mootant-ignore-next-line first',
        '  [b],',
        ')',
      ],
      ignored: true,
    },
    {
      lines: ['// mootant-ignore-next-line first', 'f(', '  a,', '  [b],', ')'],
      ignored: false,
    },
    {
      lines: [
        'f(',
        '  a,',
        '  // mootant-ignore-start first',
        '  [b],',
        '  // mootant-ignore-end',
        ')',
      ],
      ignored: true,
    },
    {
      lines: [
        '// mootant-ignore-start first',
        'f(',
        '  a,',
        '  // mootant-ignore-end',
        '  [b],',
        ')',
      ],
      ignored: false,
    },
    {
      lines: ['f(', '  a,', '  [b],', ')', '// mootant-ignore-file first'],
      ignored: true,
    },
  ])(
    'looks up the ignore directives of a mutant at its focus in $lines',
    ({ ignored, lines }) => {
      let { candidates } = collect(lines, [
        activate('first', 0, emptyLastArray),
      ])

      expect(
        candidates.map(candidate => candidate.ignoreRule !== null),
      ).toStrictEqual([ignored])
    },
  )

  it('looks up the ignore directives of an argument removal at its argument', () => {
    let { candidates } = collect(
      [
        'useEffect(',
        '  sync,',
        '  // mootant-ignore-next-line first',
        '  [a],',
        ')',
      ],
      [activate('first', 0, () => ({ CallExpression: removeArguments }))],
    )

    expect(
      candidates.map(candidate => candidate.ignoreRule !== null),
    ).toStrictEqual([false, true])
  })

  it('checks a removal against the value that advances a loop by its literal', () => {
    let lines = [
      'while (!state.done) {',
      '  state = { done: step(), value }',
      '}',
    ]
    let mutator = activate('first', 0, () => ({ ObjectExpression: removeAll }))
    let { candidates, skipped } = collect(lines, [mutator], { skipped: true })

    expect(candidates).toStrictEqual([])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.kind,
        candidate.start,
        candidate.end,
        candidate.focus,
      ]),
    ).toStrictEqual([
      ['loop-advance', 'property', 34, 48, { start: 34, text: '', end: 46 }],
      ['loop-advance', 'property', 46, 53, { start: 48, text: '', end: 53 }],
    ])
    expect(
      collect(lines, [mutator], { timeouts: true }).candidates,
    ).toHaveLength(2)
  })

  it('skips a removal that would join }} in a Vue interpolation', () => {
    let { candidates, skipped } = collect(
      ['f({a: {b},c})'],
      [activate('first', 0, () => ({ ObjectExpression: removeAll }))],
      {
        expressions: [{ delimiter: '}}', wrap: 'value', start: 0, end: 13 }],
        skipped: true,
      },
    )

    expect(
      candidates.map(candidate => [
        candidate.start,
        candidate.end,
        candidate.text,
      ]),
    ).toStrictEqual([
      [3, 10, ''],
      [7, 8, ''],
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.start,
        candidate.end,
        candidate.reason,
      ]),
    ).toStrictEqual([
      [
        'template-text',
        9,
        11,
        'it would write }}, which ends the interpolation',
      ],
    ])
  })

  it('fits replacements into the Vue template code around them', () => {
    let mutator = activate('first', 0, () => ({
      Identifier: node => [{ text: node.name === 'b' ? "`'`" : "''", node }],
    }))
    let { candidates, skipped } = collect(['f(a, b)'], [mutator], {
      expressions: [{ delimiter: "'", wrap: 'value', start: 2, end: 6 }],
      skipped: true,
    })

    expect(
      candidates.map(candidate => [candidate.start, candidate.text]),
    ).toStrictEqual([
      [0, "''"],
      [2, '""'],
    ])
    expect(
      skipped.map(candidate => [
        candidate.rule,
        candidate.start,
        candidate.reason,
      ]),
    ).toStrictEqual([
      ['template-text', 5, "it would write ', which ends the attribute value"],
    ])
  })

  it.each([
    ["import { createSignal } from 'solid-js'", true],
    ['', false],
  ])(
    'skips the changes that need new JSX braces after %j: %s',
    (header, solid) => {
      let source = [
        header,
        'let view = (',
        '  <p title="a" lang={\'en\'}>',
        "    {'Hi'} <b hidden>{count + 1}</b>",
        // eslint-disable-next-line no-template-curly-in-string
        '    <Card label="b" size={2}>{\'c\'}{`d`}{`e${f}`}</Card>',
        '  </p>',
        ')',
      ]
      let { diagnostics, candidates, skipped } = collect(
        source,
        [
          activate('first', 0, () => ({
            JSXAttribute: node =>
              node.name.name === 'hidden' || node.name.name === 'lang' ?
                [{ text: '', node }]
              : [],
            Literal: node => [
              { text: typeof node.value === 'number' ? '0' : "'z'", node },
            ],
            BinaryExpression: node => [{ text: 'count - 1', node }],
          })),
          activate('acme/templates', 1, () => ({
            TemplateLiteral: node => [{ text: "'z'", node }],
          })),
        ],
        { file: 'view.tsx', skipped: true },
      )
      let text = source.join('\n')
      let kept = [
        ["lang={'en'}", 'first'],
        ['count + 1', 'first'],
        ['1', 'first'],
        ['"b"', 'first'],
        ['2', 'first'],
        // eslint-disable-next-line no-template-curly-in-string
        ['`e${f}`', 'acme/templates'],
      ]
      let solidSkips = [
        [
          '"a"',
          'first',
          'Mootant cannot switch a mutant on in a quoted attribute value of a built-in element: Solid writes it into the template, and the code that switches mutants on into code that runs after refs',
        ],
        [
          "'en'",
          'first',
          'Mootant cannot switch a mutant on at a constant in JSX braces: Solid compiles it as it compiles a quoted value, and the code that switches mutants on as code that runs later',
        ],
        [
          "'Hi'",
          'first',
          'Mootant cannot switch a mutant on at a constant in JSX braces: Solid compiles it as it compiles a quoted value, and the code that switches mutants on as code that runs later',
        ],
        [
          'hidden',
          'first',
          'Mootant cannot switch a mutant on at a child element: Solid inserts a child in braces after a marker, or passes it to a component as a function',
        ],
        [
          "'c'",
          'first',
          'Mootant cannot switch a mutant on at a constant in JSX braces: Solid compiles it as it compiles a quoted value, and the code that switches mutants on as code that runs later',
        ],
        [
          '`d`',
          'acme/templates',
          'Mootant cannot switch a mutant on at a constant in JSX braces: Solid compiles it as it compiles a quoted value, and the code that switches mutants on as code that runs later',
        ],
      ]

      expect(diagnostics).toStrictEqual([])
      expect(
        candidates.map(candidate => [
          text.slice(
            candidate.focus?.start ?? candidate.start,
            candidate.focus?.end ?? candidate.end,
          ),
          candidate.registered.id,
        ]),
      ).toStrictEqual(
        solid ? kept : (
          [
            ...kept,
            ...solidSkips.map(([original, id]) => [original, id]),
          ].toSorted((a, b) => text.indexOf(a[0]!) - text.indexOf(b[0]!))
        ),
      )
      expect(
        skipped.map(candidate => [
          text.slice(
            candidate.focus?.start ?? candidate.start,
            candidate.focus?.end ?? candidate.end,
          ),
          candidate.registered.id,
          candidate.reason,
          candidate.rule,
          candidate.heuristic,
        ]),
      ).toStrictEqual(
        solid ?
          solidSkips.map(entry => [...entry, 'invalid-target', true])
        : [],
      )
    },
  )

  it.each([
    [
      "import { createSignal } from 'solid-js'",
      'invalid-target',
      'Mootant cannot switch a mutant on in a quoted attribute value of a built-in element: Solid writes it into the template, and the code that switches mutants on into code that runs after refs',
    ],
    ['', 'implicit-role', 'it is left to second'],
  ])(
    'skips a quoted value that its visitor leaves to another mutant after %j by %s',
    (header, rule, reason) => {
      let { diagnostics, candidates, skipped } = collect(
        [header, 'let view = <div><span role="status" title="a" /></div>'],
        [
          activate('first', 0, () => ({
            JSXAttribute: node => [
              {
                skip:
                  node.name.name === 'role' ?
                    {
                      by: { mutator: 'second', node },
                      reason: 'it is left to second',
                      rule: 'implicit-role',
                    }
                  : {
                      reason: 'it only changes a title',
                      rule: 'jsx-attribute',
                    },
                node: node.value!,
                text: '""',
              },
            ],
          })),
        ],
        { file: 'view.tsx', skipped: true },
      )

      expect(diagnostics).toStrictEqual([])
      expect(candidates).toStrictEqual([])
      expect(
        skipped.map(candidate => [candidate.rule, candidate.reason]),
      ).toStrictEqual([
        [rule, reason],
        ['jsx-attribute', 'it only changes a title'],
      ])
    },
  )

  it('keeps a skip that its visitor leaves to another mutant at a node outside the runtime code', () => {
    let { diagnostics, skipped } = collect(
      [
        "import { createSignal } from 'solid-js'",
        'let view = <span role="status" />',
      ],
      [
        activate('first', 0, () => ({
          JSXAttribute: node => [
            {
              skip: { reason: 'it is left to second', rule: 'implicit-role' },
              node: { ...node.value! },
              text: '""',
            },
          ],
        })),
      ],
      { file: 'view.tsx', skipped: true },
    )

    expect(diagnostics).toStrictEqual([])
    expect(skipped.map(candidate => candidate.rule)).toStrictEqual([
      'implicit-role',
    ])
  })

  it('skips the replacement of a node inside a build-time macro, short of the whole macro', () => {
    // spell-checker: disable-next-line
    let source = '@lingui/react/macro'
    let { diagnostics, candidates, skipped } = collect(
      [
        `import { Trans } from '${source}'`,
        'let view = <p><Trans>Read <a href={href}>docs</a></Trans>{1}</p>',
      ],
      [
        activate('first', 0, () => ({
          JSXElement: (node, parent) =>
            parent?.type === 'JSXElement' ? [{ text: '', node }] : [],
          Literal: node => [{ text: '0', node }],
          JSXText: node => [{ text: '', node }],
        })),
      ],
      { file: 'view.tsx', skipped: true },
    )
    let reason = `the Trans macro of ${source} reads the code inside it as written, so the code that switches mutants on would change what the macro builds`

    expect(diagnostics).toStrictEqual([])
    expect(candidates.map(candidate => candidate.text)).toStrictEqual([
      '<p>{1}</p>',
      '0',
    ])
    expect(
      skipped.map(candidate => [candidate.rule, candidate.reason]),
    ).toStrictEqual([
      ['compiler-macro', reason],
      ['compiler-macro', reason],
      ['compiler-macro', reason],
    ])
  })
})

/**
 * Empties the array a call ends with, as a change of the whole call whose focus
 * is the array.
 *
 * @param context - Context of the mutator.
 * @returns Visitors of the mutator.
 */
function emptyLastArray(
  context: MutatorContext,
): ReturnType<Mutator['create']> {
  return {
    CallExpression(node) {
      let last = node.arguments.at(-1)
      if (last?.type !== 'ArrayExpression') {
        return []
      }
      let focus = { start: last.start, end: last.end, text: '[]' }
      return [{ text: context.sourceCode.editText(node, [focus]), focus, node }]
    },
  }
}

/**
 * Removes every element of an array literal, holes aside, or member of an
 * object literal, each as the replacement of the element with an empty text.
 *
 * @param node - Array or object literal.
 * @returns One removal per element or member.
 */
function removeAll(node: ObjectExpression | ArrayExpression): Replacement[] {
  let elements =
    node.type === 'ArrayExpression' ? node.elements : node.properties
  return elements
    .filter(element => element !== null)
    .map(element => ({ solitary: [element], node: element, text: '' }))
}

/**
 * Removes every argument of a call or `new`, each as the replacement of the
 * argument with an empty text.
 *
 * @param node - Call or `new` expression.
 * @returns One removal per argument.
 */
function removeArguments(node: CallExpression | NewExpression): Replacement[] {
  return node.arguments.map(argument => ({ node: argument, text: '' }))
}
