import { describe, expect, it } from 'vitest'

import type { BunOutcome } from '../../../adapters/bun/types/bun-outcome'
import type { BunRecord } from '../../../adapters/bun/types/bun-record'
import type { DryTest } from '../../../types/adapter/dry-test'

import { createBunOutcome } from '../../helpers/create-bun-outcome'
import { buildDryFile } from '../../../adapters/bun/build-dry-file'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { readBunRun } from '../../../adapters/bun/read-bun-run'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunOpen } from '../../helpers/create-bun-open'
import { createBunEnd } from '../../helpers/create-bun-end'
import { createBunTry } from '../../helpers/create-bun-try'

/**
 * Records with which every process of `/p/a.test.ts` begins.
 */
const START: BunRecord[] = [
  { kind: 'start', time: 100, early: [] },
  { file: '/p/a.test.ts', kind: 'load' },
]

/**
 * Builds the report of `/p/a.test.ts`.
 *
 * @param records - Records of its process after those of its start.
 * @param fields - What differs from a clean exit.
 * @returns The test file, its tests and its hang.
 */
function build(
  records: BunRecord[],
  fields: Partial<BunOutcome> = {},
): ReturnType<typeof buildDryFile> {
  let outcome = createBunOutcome([...START, ...records], fields)
  return buildDryFile(outcome, readBunRun(outcome, '/p/a.test.ts'), {
    timeouts: { file: 60_000, test: 60_000 },
    file: '/p/a.test.ts',
    root: '/p',
  })
}

/**
 * Lists what a report says of the tries of its tests.
 *
 * @param tests - Tests of the report.
 * @returns Name and outcome of each test.
 */
function listOutcomes(tests: DryTest[]): [string, string][] {
  return tests.map(({ tries, name }) => {
    let facts = tries[0]!
    let failed = facts.failed ? 'failed' : 'passed'
    return [name, facts.skipped ? 'skipped' : failed]
  })
}

describe('buildDryFile', () => {
  it('reports each test with its one try, its place and its coverage', () => {
    let { tests, hung } = build(
      [
        createBunOpen({ name: 'outer > a', occurrence: 1 }),
        createBunTry({
          covers: ['m1', 'm2'],
          name: 'outer > a',
          occurrence: 1,
          hits: 4,
        }),
        createBunEnd({ opened: 110, ended: 130 }),
      ],
      { cases: [createBunCase('outer > a', { duration: 12, line: 7 })] },
    )
    let id = getTestId('/p', '/p/a.test.ts', {
      name: 'outer > a',
      occurrence: 1,
    })

    expect(tests).toStrictEqual([
      {
        tries: [
          {
            covers: ['m1', 'm2'],
            timedOut: false,
            skipped: false,
            reached: false,
            message: null,
            failed: false,
            mutant: null,
            duration: 12,
            strays: [],
            test: id,
            hits: 4,
          },
        ],
        file: '/p/a.test.ts',
        name: 'outer > a',
        project: '',
        line: 7,
        id,
      },
    ])
    expect(hung).toBeNull()
  })

  it('splits the time of the process into the load, the tests and the rest', () => {
    let { entry } = build(
      [
        createBunOpen({ name: 'a' }),
        createBunTry({ name: 'a' }),
        createBunEnd({
          concurrent: true,
          covers: ['m'],
          opened: 140,
          ended: 200,
          hits: 3,
        }),
      ],
      { cases: [createBunCase('a', { duration: 25 })], exited: 230 },
    )

    expect(entry).toStrictEqual({
      file: '/p/a.test.ts',
      dependencies: null,
      loadFailed: false,
      loadDuration: 40,
      hookDuration: 65,
      concurrent: true,
      covers: ['m'],
      project: '',
      errors: [],
      hits: 3,
    })
  })

  it('counts the whole time as the load of a file whose tests are all skipped', () => {
    let { entry, tests } = build([createBunEnd({ opened: null, ended: 150 })], {
      cases: [createBunCase('a', { outcome: 'skipped' })],
      exited: 150,
    })

    expect(entry).toMatchObject({
      loadFailed: false,
      loadDuration: 50,
      hookDuration: 0,
    })
    expect(tests).toStrictEqual([])
  })

  it('takes no time from the rest that the clock of the report has too much', () => {
    let { entry } = build(
      [
        createBunOpen({ name: 'a' }),
        createBunTry({ name: 'a' }),
        createBunEnd({ opened: 100, ended: 110 }),
      ],
      { cases: [createBunCase('a', { duration: 30 })], exited: 120 },
    )

    expect(entry.hookDuration).toBe(0)
  })

  it('takes the word of the report for what became of a test, and the message of the record', () => {
    let { entry, tests } = build(
      [
        createBunOpen({ name: 'failing' }),
        createBunTry({ message: 'live', name: 'failing', failed: true }),
        createBunOpen({ name: 'failed', seq: 1 }),
        createBunTry({ message: 'live', name: 'failed', failed: true, seq: 1 }),
        createBunOpen({ name: 'later', seq: 2 }),
        createBunTry({ name: 'later', seq: 2 }),
        createBunOpen({ name: 'skipped', seq: 3 }),
        createBunTry({ name: 'skipped', skipped: true, covers: ['m'], seq: 3 }),
        createBunEnd(),
      ],
      {
        cases: [
          createBunCase('failing'),
          createBunCase('failed', { outcome: 'failed', message: 'report' }),
          createBunCase('later', { outcome: 'failed', message: 'report' }),
          createBunCase('fixture', { outcome: 'failed', message: 'report' }),
          createBunCase('skipped', { outcome: 'skipped' }),
        ],
        code: 1,
      },
    )

    expect(listOutcomes(tests)).toStrictEqual([
      ['failing', 'passed'],
      ['failed', 'failed'],
      ['later', 'failed'],
      ['fixture', 'failed'],
      ['skipped', 'skipped'],
    ])
    expect(tests.map(test => test.tries[0]!.message)).toStrictEqual([
      null,
      'live',
      'report',
      'report',
      null,
    ])
    expect(tests.at(-1)!.tries[0]!.covers).toStrictEqual(['m'])
    expect(entry).toMatchObject({ loadFailed: false, errors: [] })
  })

  it('tells the limit of Bun when a test ran out of it, not when it ran out of one of node:test', () => {
    let limit = 'test timed out'
    let { tests } = build(
      [
        createBunOpen({ name: 'bun', timeout: 20 }),
        createBunTry({ failed: true, name: 'bun' }),
        createBunOpen({ timeout: 5000, name: 'node', seq: 1 }),
        createBunTry({
          message: 'test timed out after 30ms',
          timedOut: true,
          failed: true,
          name: 'node',
          seq: 1,
        }),
        createBunEnd(),
      ],
      {
        cases: [
          createBunCase('bun', {
            outcome: 'failed',
            message: limit,
            timedOut: true,
          }),
          createBunCase('node', { outcome: 'failed', message: 'x' }),
        ],
        code: 1,
      },
    )

    expect(tests.map(test => test.tries[0])).toMatchObject([
      {
        message:
          'test timed out. The test has a limit of 20 ms and each of its hooks one of its own; raise the one that ran out, or --timeout in the test script.',
        timedOut: true,
      },
      { message: 'test timed out after 30ms', timedOut: true },
    ])
  })

  it('counts a time limit of node:test only against a test that failed', () => {
    let { tests } = build(
      [
        createBunOpen({ name: 'a' }),
        createBunTry({ timedOut: true, failed: true, name: 'a' }),
        createBunEnd(),
      ],
      { cases: [createBunCase('a')] },
    )

    expect(tests[0]!.tries[0]).toMatchObject({ timedOut: false, failed: false })
  })

  it('fails the file for what failed outside its tests, and keeps the tests', () => {
    let { entry, tests } = build(
      [
        createBunOpen({ name: 'a' }),
        createBunTry({ name: 'a' }),
        createBunEnd({ covers: ['m'] }),
      ],
      {
        cases: [
          createBunCase('a'),
          createBunCase('outer > (unnamed)', {
            message: 'in a hook',
            outcome: 'failed',
          }),
          createBunCase('(unhandled error)', {
            outcome: 'failed',
            message: 'stray',
          }),
        ],
        code: 1,
      },
    )

    expect(entry).toMatchObject({
      errors: ['in a hook', 'stray'],
      loadFailed: true,
      covers: ['m'],
    })
    expect(listOutcomes(tests)).toStrictEqual([['a', 'passed']])
  })

  it.each([
    [{ code: 1 }, 'The test process ended with exit code 1 and ran no test.'],
    [
      { signal: 'SIGKILL', code: null },
      'The test process ended with SIGKILL and ran no test.',
    ],
  ] as const)(
    'fails a file without a test whose process ended with %j',
    (fields, error) => {
      let { entry } = build([createBunEnd()], fields)

      expect(entry).toMatchObject({ loadFailed: true, errors: [error] })
    },
  )

  it('makes nothing of an exit code without a failure, as a test can set it', () => {
    let { entry } = build(
      [
        createBunOpen({ name: 'a' }),
        createBunTry({ name: 'a' }),
        createBunEnd(),
      ],
      { cases: [createBunCase('a')], code: 3 },
    )

    expect(entry).toMatchObject({ loadFailed: false, errors: [] })
  })

  it.each<[string, BunRecord[], Partial<BunOutcome>]>([
    [
      'The test process exited with code 0 before the test file ended.',
      [createBunEnd({ covers: ['m'] })],
      { cases: null, code: 0 },
    ],
    [
      'The test process was stopped by SIGSEGV before the test file ended.',
      [],
      { signal: 'SIGSEGV', cases: null, code: null },
    ],
    [
      'The test process exited with code 0 before the test file ended.',
      [],
      { cases: [createBunCase('a')], code: 0 },
    ],
    [
      'The test process ran past its time limit and was stopped.',
      [createBunEnd()],
      {
        cases: [createBunCase('a')],
        signal: 'SIGKILL',
        code: null,
        hung: true,
      },
    ],
  ])(
    'gives no test of a file that has no whole report, no end or a hang: %s %j',
    (error, records, fields) => {
      let { entry, tests } = build(
        [createBunOpen({ name: 'a' }), createBunTry({ name: 'a' }), ...records],
        fields,
      )

      expect(entry).toMatchObject({ loadFailed: true, errors: [error] })
      expect(tests).toStrictEqual([])
    },
  )

  it('knows neither times nor reads of a file whose process wrote no end', () => {
    let { entry } = build([], { cases: null, exited: 500, code: 1 })

    expect(entry).toMatchObject({
      concurrent: false,
      hookDuration: 0,
      loadDuration: 0,
      covers: [],
      hits: 0,
    })
    expect(entry).not.toHaveProperty('environment')
    expect(entry).not.toHaveProperty('modified')
  })

  it.each([
    {
      budget:
        '60 s plus the longest limit of the tests that ran with it, 5000 ms, not counting the limits of hooks',
      limits: [5000, 20],
    },
    {
      budget:
        "60 s plus the test's own limit of 20 ms, not counting the limits of its hooks; if it needs longer, raise that limit",
      limits: [20, 20],
    },
    {
      budget: '60 s, not counting the limits of its hooks',
      limits: [0, 0],
    },
  ])(
    'names the test that opened last when the watchdog stopped the process, and the longest limit of those that ran: $limits',
    ({ limits, budget }) => {
      let { entry, tests, hung } = build(
        [
          createBunOpen({ timeout: limits[0]!, name: 'a' }),
          createBunOpen({ timeout: limits[1]!, name: 'b', seq: 1 }),
        ],
        { signal: 'SIGKILL', cases: null, code: null, hung: true },
      )

      expect(hung).toStrictEqual({
        test: getTestId('/p', '/p/a.test.ts', { occurrence: 0, name: 'b' }),
        file: '/p/a.test.ts',
        name: 'b',
        budget,
      })
      expect(entry.loadFailed).toBe(true)
      expect(tests).toStrictEqual([])
    },
  )

  it('names the file when the process hung outside its tests', () => {
    let { hung } = build(
      [createBunOpen({ name: 'a' }), createBunTry({ name: 'a' })],
      { signal: 'SIGKILL', cases: null, code: null, hung: true },
    )

    expect(hung).toStrictEqual({
      budget: '60 s, not counting the limits of hooks',
      file: '/p/a.test.ts',
      name: null,
      test: null,
    })
  })
})
