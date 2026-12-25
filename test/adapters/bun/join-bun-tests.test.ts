import { describe, expect, it } from 'vitest'

import type { BunRecord } from '../../../adapters/bun/types/bun-record'
import type { BunCase } from '../../../adapters/bun/types/bun-case'

import { joinBunTests } from '../../../adapters/bun/join-bun-tests'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunEnd } from '../../helpers/create-bun-end'
import { createBunTry } from '../../helpers/create-bun-try'

/**
 * Characters that XML does not have, so no report has them.
 */
const LOST = String.fromCodePoint(0, 0x1b, 0xff_fe, 0xff_ff)

/**
 * Characters that a report keeps, although they print nothing of their own.
 */
const KEPT = String.fromCodePoint(9, 10, 13, 0x7f, 0x85, 0xff_fd)

/**
 * Joins cases with records.
 *
 * @param cases - Cases of the report.
 * @param records - Records of the process.
 * @returns Name, kind and position of the record of each test, and the
 *   positions of the records without a case.
 */
function join(
  cases: BunCase[],
  records: BunRecord[],
): { tests: [string, string, number | null][]; lost: number[] } {
  let { tests, lost } = joinBunTests(cases, records)
  return {
    tests: tests.map(test => [test.name, test.kind, test.live?.seq ?? null]),
    lost: lost.map(record => record.seq),
  }
}

describe('joinBunTests', () => {
  it('gives each case the record of its test, with what the report says of it', () => {
    let entry = createBunCase('outer > a', {
      outcome: 'failed',
      message: 'boom',
      duration: 12,
      line: 7,
    })
    let live = createBunTry({
      name: 'outer > a',
      message: 'live',
      covers: ['m'],
      occurrence: 1,
      failed: true,
      seq: 1,
    })

    expect(
      joinBunTests(
        [entry],
        [{ file: '/p/a.ts', kind: 'load' }, live, { kind: 'bail', seq: 1 }],
      ),
    ).toStrictEqual({
      tests: [{ ...entry, message: 'live', occurrence: 1, kind: 'test', live }],
      lost: [],
    })
  })

  it('takes the last attempt of a retried test, at the place where it ended', () => {
    let { tests } = joinBunTests(
      [
        createBunCase('a', { outcome: 'failed' }),
        createBunCase('a', { outcome: 'failed' }),
      ],
      [
        createBunTry({ message: 'first', failed: true, name: 'a', seq: 0 }),
        createBunTry({ message: 'other', failed: true, name: 'a', seq: 1 }),
        createBunTry({ message: 'last', failed: true, name: 'a', seq: 0 }),
      ],
    )

    expect(tests.map(test => test.live!.message)).toStrictEqual([
      'other',
      'last',
    ])
  })

  it.each([
    [
      'by their order, whatever the records say, as Bun turns the result of test.failing around',
      [0, 1, 2],
      false,
    ],
    [
      'by how they ended, then by their order, when they overlapped',
      [1, 0, 2],
      true,
    ],
  ])('tells tests of one name apart %s', (_, positions, overlapped) => {
    let cases = [
      createBunCase('a'),
      createBunCase('a', { outcome: 'failed' }),
      createBunCase('a'),
    ]

    expect(
      join(cases, [
        createBunTry({ failed: true, overlapped, name: 'a', seq: 0 }),
        createBunTry({ overlapped, name: 'a', seq: 1 }),
        createBunTry({ overlapped, name: 'a', seq: 2 }),
        createBunEnd({ concurrent: true }),
      ]),
    ).toStrictEqual({
      tests: positions.map(seq => ['a', 'test', seq]),
      lost: [],
    })
  })

  it('leaves a failure its record when a test.failing of the same name overlapped it', () => {
    expect(
      join(
        [createBunCase('a'), createBunCase('a', { outcome: 'failed' })],
        [
          createBunTry({ overlapped: true, failed: true, name: 'a', seq: 0 }),
          createBunTry({ overlapped: true, failed: true, name: 'a', seq: 1 }),
          createBunEnd({ concurrent: true }),
        ],
      ),
    ).toStrictEqual({
      tests: [
        ['a', 'test', 0],
        ['a', 'test', 1],
      ],
      lost: [],
    })
  })

  it('leaves the record of a test.failing to it when a suite hook failed, which has its name', () => {
    let passed = createBunCase('(unnamed)')
    let failed = createBunCase('(unnamed)', { outcome: 'failed' })
    let record = createBunTry({ name: '(unnamed)', failed: true })

    expect(join([passed, failed], [record])).toStrictEqual({
      tests: [
        ['(unnamed)', 'test', 0],
        ['(unnamed)', 'hook', null],
      ],
      lost: [],
    })
    expect(join([failed, passed], [record])).toStrictEqual({
      tests: [
        ['(unnamed)', 'hook', null],
        ['(unnamed)', 'test', 0],
      ],
      lost: [],
    })
  })

  it('takes a record that ended in another way than the case when there is no other', () => {
    expect(
      join(
        [createBunCase('a'), createBunCase('b', { outcome: 'failed' })],
        [
          createBunTry({ overlapped: true, failed: true, name: 'a', seq: 0 }),
          createBunTry({ overlapped: true, name: 'b', seq: 1 }),
        ],
      ),
    ).toStrictEqual({
      tests: [
        ['a', 'test', 0],
        ['b', 'test', 1],
      ],
      lost: [],
    })
  })

  it('leaves the record of a test that passed to it when another of its name failed without one, as in a fixture', () => {
    expect(
      join(
        [createBunCase('a', { outcome: 'failed' }), createBunCase('a')],
        [createBunTry({ name: 'a', seq: 0 })],
      ),
    ).toStrictEqual({
      tests: [
        ['a', 'test', null],
        ['a', 'test', 0],
      ],
      lost: [],
    })
  })

  it('leaves out a test that Bun skipped and keeps one that skipped itself', () => {
    let skipped = { outcome: 'skipped' } as const

    expect(
      join(
        [
          createBunCase('a', skipped),
          createBunCase('b', skipped),
          createBunCase('c', skipped),
          createBunCase('c'),
        ],
        [
          createBunTry({ skipped: true, name: 'b', seq: 0 }),
          createBunTry({ name: 'c', seq: 1 }),
          createBunTry({ skipped: true, name: 'c', seq: 2 }),
        ],
      ),
    ).toStrictEqual({
      tests: [
        ['b', 'test', 0],
        ['c', 'test', 2],
        ['c', 'test', 1],
      ],
      lost: [],
    })
  })

  it('takes a record that does not tell of a skip for a todo test that ran', () => {
    expect(
      join(
        [createBunCase('a', { outcome: 'skipped' })],
        [createBunTry({ name: 'a' })],
      ),
    ).toStrictEqual({ tests: [['a', 'test', 0]], lost: [] })
  })

  it('knows the failure of a suite hook and an error outside tests, also beside tests of these names', () => {
    let failed = { outcome: 'failed' } as const

    expect(
      join(
        [
          createBunCase('outer > (unnamed)', failed),
          createBunCase('(unnamed)', failed),
          createBunCase('(unhandled error)', failed),
          createBunCase('(unhandled error)', failed),
          createBunCase('(unhandled error)'),
          createBunCase('in a fixture', failed),
        ],
        [
          createBunTry({ name: '(unhandled error)', failed: true, seq: 0 }),
          createBunTry({ name: '(unnamed)', failed: true, seq: 1 }),
          createBunTry({ name: '(unhandled error)', seq: 2 }),
        ],
      ),
    ).toStrictEqual({
      tests: [
        ['outer > (unnamed)', 'hook', null],
        ['(unnamed)', 'test', 1],
        ['(unhandled error)', 'test', 0],
        ['(unhandled error)', 'error', null],
        ['(unhandled error)', 'test', 2],
        ['in a fixture', 'test', null],
      ],
      lost: [],
    })
  })

  it('takes a test without a title that failed after its record for a test, once every other case has its record, and never one that skipped itself', () => {
    let untitled = createBunCase('(unnamed)', { outcome: 'failed' })
    let passed = createBunTry({ name: '(unnamed)' })

    expect(join([untitled], [passed])).toStrictEqual({
      tests: [['(unnamed)', 'test', 0]],
      lost: [],
    })
    expect(
      join([untitled, createBunCase('(unnamed)')], [passed]),
    ).toStrictEqual({
      tests: [
        ['(unnamed)', 'hook', null],
        ['(unnamed)', 'test', 0],
      ],
      lost: [],
    })
    expect(
      join(
        [untitled, createBunCase('(unnamed)', { outcome: 'skipped' })],
        [createBunTry({ name: '(unnamed)', skipped: true })],
      ),
    ).toStrictEqual({
      tests: [
        ['(unnamed)', 'hook', null],
        ['(unnamed)', 'test', 0],
      ],
      lost: [],
    })
  })

  it('compares names without suites that have no title and without what XML cannot hold, and keeps them whole', () => {
    let names = [
      ' >  > a',
      'outer >  >  > b',
      `c${LOST}d${KEPT}e`,
      `half ${String.fromCodePoint(0xd8_3d)}`,
    ]
    let cases = [
      'a',
      'outer > b',
      `cd${KEPT}e`,
      `half ${String.fromCodePoint(0xff_fd)}`,
    ].map(name => createBunCase(name))

    expect(
      join(
        cases,
        names.map((name, seq) => createBunTry({ name, seq })),
      ),
    ).toStrictEqual({
      tests: names.map((name, seq) => [name, 'test', seq]),
      lost: [],
    })
  })

  it('names the records that no case has', () => {
    expect(
      join(
        [createBunCase('a')],
        [
          createBunTry({ name: 'a', seq: 0 }),
          createBunTry({ name: 'a', seq: 1 }),
          createBunTry({ name: 'b', seq: 2 }),
        ],
      ),
    ).toStrictEqual({ tests: [['a', 'test', 0]], lost: [1, 2] })
  })
})
