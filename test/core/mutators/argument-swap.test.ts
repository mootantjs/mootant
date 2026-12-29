import { describe, expect, it } from 'vitest'

import { listMutatedSources } from '../../helpers/list-mutated-sources'
import { generateCandidates } from '../../helpers/generate-candidates'
import { listMutantTexts } from '../../helpers/list-mutant-texts'
import { generateMutants } from '../../helpers/generate-mutants'
import { listSkipped } from '../../helpers/list-skipped'

const ID = 'argument-swap'
const PROGRESS =
  'function getProgress(done: number, total: number) { return done / total }'
const STRICT = { preset: 'strict' }

describe('argumentSwap', () => {
  it.each([
    [PROGRESS, 'getProgress(done, total)', 'getProgress(total, done)'],
    [
      PROGRESS,
      'getProgress(job.done, read())',
      'getProgress(read(), job.done)',
    ],
    [PROGRESS, 'getProgress((done), total!)', 'getProgress(total!, (done))'],
    [PROGRESS, 'getProgress(done, total,)', 'getProgress(total, done,)'],
    [
      PROGRESS,
      'getProgress(\n  done, // finished\n  total, // all\n)',
      'getProgress(\n  total, // finished\n  done, // all\n)',
    ],
    [
      PROGRESS,
      'getProgress(done /* a */, /* b */ total)',
      'getProgress(total /* a */, /* b */ done)',
    ],
    [
      'function move(file: File, from: string, to: string) { return [from, to] }',
      'move(file, from, to)',
      'move(file, to, from)',
    ],
    [
      'const onMove = (from: Point, to: Point) => { draw(from, to) }',
      'onMove?.(from, to)',
      'onMove?.(to, from)',
    ],
    [
      'const onMove = (from: Point, to: Point) => { draw(from, to) }',
      'onMove?.(from, to).length',
      'onMove?.(to, from).length',
    ],
    [
      'function link(this: App, from: string, to: string) { return [from, to] }',
      'link(source, target)',
      'link(target, source)',
    ],
    [
      'function link(from: {id: string}, to: {\n  id: string }) { return [from, to] }',
      'link(source, target)',
      'link(target, source)',
    ],
    [
      "function link(from?: string, to: string = '') { return [from, to] }",
      'link(source, target)',
      'link(target, source)',
    ],
    [
      'function link({ id }: Node, to: Node) { return [id, to] }',
      'link(source, target)',
      'link(target, source)',
    ],
    [
      'function link(from: string, to: string, ...rest: string[]) { return from }',
      'link(source, target)',
      'link(target, source)',
    ],
    [
      'function link(from: Node, to: Node, by: Node) { return [from, to, by] }',
      'link(source, target)',
      'link(target, source)',
    ],
  ])(
    'swaps two arguments of one type: %s %s',
    (declaration, call, expected) => {
      expect(listMutantTexts(ID, [declaration, `x = ${call}`])).toStrictEqual([
        `${call} -> ${expected}`,
      ])
    },
  )

  it('swaps the arguments after the module path of a require', () => {
    expect(
      listMutantTexts(ID, [
        'function require(id: T, from: T, to: T) { return [id, from, to] }',
        'require(id, source, target)',
      ]),
    ).toStrictEqual([
      'require(id, source, target) -> require(id, target, source)',
    ])
  })

  it('swaps each pair of neighbors', () => {
    expect(
      listMutantTexts(ID, [
        'function mix(red: number, green: number, blue: number) {',
        '  return [red, green, blue]',
        '}',
        'mix(red, green, blue)',
      ]),
    ).toStrictEqual([
      'mix(red, green, blue) -> mix(green, red, blue)',
      'mix(red, green, blue) -> mix(red, blue, green)',
    ])
  })

  it.each(['link', 'private link', '#link'])(
    'swaps the arguments of the method %s called on this',
    method => {
      let name = method.replace('private ', '')

      expect(
        listMutantTexts(ID, [
          `class Graph { ${method}(from: Node, to: Node) { return [from, to] }`,
          `  start() { this.${name}(source, target) } }`,
        ]),
      ).toStrictEqual([
        `this.${name}(source, target) -> this.${name}(target, source)`,
      ])
    },
  )

  it('reports the two arguments and what stands between them', () => {
    let source = `${PROGRESS}\ngetProgress(/* now */ done, total)`
    let mutant = generateMutants(source).find(({ mutator }) => mutator === ID)

    expect(mutant!.focus).toStrictEqual({
      start: source.lastIndexOf('done'),
      end: source.length - 1,
      text: 'total, done',
    })
  })

  it.each([
    ['getProgress(1, 2)', 'getProgress(2, 1)'],
    ['getProgress(done, 2)', 'getProgress(2, done)'],
    ['getProgress(a + b, total)', 'getProgress(total, a + b)'],
  ])(
    'leaves %s to the mutants inside it in recommended and swaps it in strict',
    (call, expected) => {
      expect(listMutantTexts(ID, [PROGRESS, call])).toStrictEqual([])
      expect(listMutantTexts(ID, [PROGRESS, call], STRICT)).toStrictEqual([
        `${call} -> ${expected}`,
      ])
    },
  )

  it.each([
    [PROGRESS, 'getProgress(done, done)'],
    [PROGRESS, 'getProgress(...pair, total)'],
    [PROGRESS, 'getProgress(done, total, ...rest)'],
    [PROGRESS, 'getProgress(done)'],
    [PROGRESS, 'getProgress()'],
    [
      'function link(from: string, to: number) { return [from, to] }',
      'link(source, target)',
    ],
    [
      "function tag(from: 'not found', to: 'notfound') { return [from, to] }",
      'tag(source, target)',
    ],
    [
      'function require(id: string, base: string) { return base + id }',
      'require(source, target)',
    ],
    ['function link(from, to) { return [from, to] }', 'link(source, target)'],
    [
      'function link(from: string, to) { return [from, to] }',
      'link(source, target)',
    ],
    [
      'function link(from: string, to?: string) { return [from, to] }',
      'link(source, target)',
    ],
    [
      "function link(from: string, to: string = '') { return [from, to] }",
      'link(source, target)',
    ],
    [
      'function link(from: string[], ...to: string[]) { return [from, to] }',
      'link(source, target)',
    ],
    ['function link(from: string) { return from }', 'link(source, target)'],
    [
      'function link(from: string, by: number, to: string) { return [from, to] }',
      'link(source, by, target)',
    ],
    [
      'let link = (from: string, to: string) => [from, to]',
      'link(source, target)',
    ],
    ["import { link } from './link'", 'link(source, target)'],
    [
      'class Link { constructor(from: string, to: string) { save(from, to) } }',
      'new Link(source, target)',
    ],
  ])('leaves the call alone: %s %s', (declaration, call) => {
    let lines = [declaration, call]

    expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([])
    expect(
      listSkipped(ID, lines.join('\n'), STRICT).filter(
        skipped => !skipped.endsWith('(duplicate duplicate)'),
      ),
    ).toStrictEqual([])
  })

  it('changes nothing without types', () => {
    expect(
      listMutantTexts(
        ID,
        ['function link(from, to) { return [from, to] }', 'link(a, b)'],
        { file: 'example.js', ...STRICT },
      ),
    ).toStrictEqual([])
  })

  it.each([
    [
      '(left: string, right: string) => left === right',
      'check(a, b) -> check(b, a) (equivalent symmetric-function)',
    ],
    [
      '(left: number, right: number) => left + right',
      'check(a, b) -> check(b, a) (equivalent symmetric-function)',
    ],
  ])('skips the call of a symmetric function: %s', (called, expected) => {
    let lines = [`const check = ${called}`, 'check(a, b)']

    expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([])
    expect(listSkipped(ID, lines.join('\n'), STRICT)).toStrictEqual([expected])
  })

  it.each([
    ['(a: string, b: string) => a + b', ['check(a, b) -> check(b, a)']],
    [
      '(value: number, min: number, max: number) => Math.min(max, Math.max(min, value))',
      ['check(a, b, c) -> check(a, c, b)'],
    ],
  ])('keeps the pairs whose order matters: %s', (called, expected) => {
    let call = expected[0]!.split(' -> ', 1)[0]!

    expect(
      listMutantTexts(ID, [`const check = ${called}`, call], STRICT),
    ).toStrictEqual(expected)
  })

  it.each([
    ['sum(next(), count)', 'sum(count, next())'],
    ['sum(count, count++)', 'sum(count++, count)'],
    ['sum((count = 1), count)', 'sum(count, (count = 1))'],
  ])('keeps the swap in %s, where it changes what runs first', (call, swap) => {
    expect(
      listMutantTexts(
        ID,
        ['const sum = (a: number, b: number) => a + b', call],
        STRICT,
      ),
    ).toStrictEqual([`${call} -> ${swap}`])
  })

  it('skips the call of a symmetric function whose arguments only read', () => {
    expect(
      listSkipped(
        ID,
        'const same = (a: string, b: string) => a === b\nsame(a.trim(), b.id)',
        STRICT,
      ),
    ).toStrictEqual([
      'same(a.trim(), b.id) -> same(b.id, a.trim()) (equivalent symmetric-function)',
    ])
  })

  it.each(['private same', '#same'])(
    'skips the symmetric method %s, which no subclass changes',
    method => {
      let name = method.replace('private ', '')
      let source = [
        `class Graph { ${method}(a: Node, b: Node) { return a === b }`,
        `  start() { this.${name}(source, target) } }`,
      ].join('\n')

      expect(listSkipped(ID, source, STRICT)).toStrictEqual([
        `this.${name}(source, target) -> this.${name}(target, source) (equivalent symmetric-function)`,
      ])
    },
  )

  it.each(['same', 'public same', 'protected same'])(
    'keeps the symmetric method %s, which a subclass may change',
    method => {
      expect(
        listMutantTexts(
          ID,
          [
            `class Graph { ${method}(a: Node, b: Node) {}`,
            '  start() { this.same(source, target) } }',
          ],
          STRICT,
        ),
      ).toStrictEqual([
        'this.same(source, target) -> this.same(target, source)',
      ])
    },
  )

  it('skips a call that no mutant can stand in for', () => {
    let lines = [PROGRESS, 'delete getProgress(done, total)']

    expect(listMutantTexts(ID, lines, STRICT)).toStrictEqual([])
    expect(listSkipped(ID, lines.join('\n'), STRICT)).toStrictEqual([
      'getProgress(done, total) -> getProgress(total, done) (invalid invalid-target)',
    ])
  })

  it('tells why it skips a swap', () => {
    let { skipped } = generateCandidates(
      [
        PROGRESS,
        'function isSame(left: string, right: string) { return left === right }',
        'delete getProgress(done, total)',
        'isSame(a, b)',
      ].join('\n'),
    )

    expect(
      skipped
        .filter(({ mutator }) => mutator === ID)
        .map(({ reason }) => reason),
    ).toStrictEqual([
      'Mootant cannot switch a mutant on for the call in this position',
      'the called function does the same with these arguments in either order',
    ])
  })

  it('keeps the removal of the whole call', () => {
    let lines = [PROGRESS, 'getProgress(done, total)']

    expect(listMutantTexts('statement-removal', lines)).toHaveLength(1)
    expect(listMutantTexts(ID, lines)).toHaveLength(1)
  })

  it('reads an ignore comment above the first argument', () => {
    let mutants = generateMutants(
      [
        PROGRESS,
        'getProgress(',
        '  // mootant-ignore-next-line argument-swap: any order works',
        '  done,',
        '  total,',
        ')',
      ].join('\n'),
    )

    expect(
      mutants
        .filter(({ mutator }) => mutator === ID)
        .map(({ status }) => status),
    ).toStrictEqual(['Ignored'])
  })

  it('changes the script of a component and not its template', () => {
    let lines = [
      '<script setup lang="ts">',
      PROGRESS,
      'let label = getProgress(done, total)',
      '</script>',
      '<template>{{ getProgress(done, total) }}</template>',
    ]

    expect(
      listMutatedSources(ID, lines.join('\n'), {
        file: 'example.vue',
        ...STRICT,
      }),
    ).toStrictEqual([
      lines.with(2, 'let label = (getProgress(total, done))').join('\n'),
    ])
  })
})
