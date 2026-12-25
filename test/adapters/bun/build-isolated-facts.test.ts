import { describe, expect, it } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { BunOutcome } from '../../../adapters/bun/types/bun-outcome'
import type { BunRecord } from '../../../adapters/bun/types/bun-record'
import type { BunCase } from '../../../adapters/bun/types/bun-case'
import type { BunTry } from '../../../adapters/bun/types/bun-run'

import { buildIsolatedFacts } from '../../../adapters/bun/build-isolated-facts'
import { createBunOutcome } from '../../helpers/create-bun-outcome'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunEnd } from '../../helpers/create-bun-end'
import { createBunTry } from '../../helpers/create-bun-try'

/**
 * Report of a unit whose process left nothing that can be pinned on the mutant.
 */
const NONE = { kind: 'inconclusive' }

/**
 * Records with which every process of `/p/a.test.ts` begins.
 */
const START: BunRecord[] = [
  { kind: 'start', time: 100, early: [] },
  { file: '/p/a.test.ts', kind: 'load' },
]

/**
 * Record of the reach of the mutant at the first evaluation of a site.
 */
const REACHED: BunRecord = { kind: 'reached', exitCode: null, hits: 1 }

/**
 * Case of a suite hook that failed.
 */
const HOOK = createBunCase('(unnamed)', {
  message: 'in a hook',
  outcome: 'failed',
})

/**
 * Case of an error outside tests.
 */
const STRAY = createBunCase('(unhandled error)', {
  outcome: 'failed',
  message: 'stray',
})

/**
 * Reads a unit of `/p/a.test.ts` with the mutant `m1` of `/p/src/a.ts`.
 *
 * @param records - Records of its process after those of its start.
 * @param fields - What differs from a clean exit.
 * @param fields.input - What differs from the third unit of a plan, in a
 *   process of its own, whose mutant no test file reaches outside tests.
 * @returns Facts of the unit, or why there are none.
 */
function read(
  records: BunRecord[],
  fields: {
    input?: Partial<Parameters<typeof buildIsolatedFacts>[1]>
  } & Partial<BunOutcome> = {},
): ReturnType<typeof buildIsolatedFacts> {
  let { input, ...rest } = fields
  return buildIsolatedFacts(
    createBunOutcome([...START, ...records], { exited: 190, ...rest }),
    {
      source: '/p/src/a.ts',
      file: '/p/a.test.ts',
      isStatic: false,
      mutant: 'm1',
      spare: false,
      quiet: true,
      root: '/p',
      unit: 2,
      ...input,
    },
  )
}

/**
 * Creates the record and the case of a failed test of a unit.
 *
 * @param name - Name of the test, whose message is `<name> failed`.
 * @param reached - Whether it failed after the mutant was reached.
 * @param fields - Other fields of the record that differ.
 * @returns Both.
 */
function fail(
  name: string,
  reached: boolean,
  fields: Partial<BunTry> = {},
): { record: BunTry; entry: BunCase } {
  return {
    record: createBunTry({
      message: `${name} failed`,
      failed: true,
      covers: null,
      reached,
      name,
      ...fields,
    }),
    entry: createBunCase(name, { message: 'of the report', outcome: 'failed' }),
  }
}

/**
 * Reads the facts of a unit as `read` does.
 *
 * @param parameters - What `read` takes.
 * @returns The facts, or null when the unit has none.
 */
function readFacts(
  ...parameters: Parameters<typeof read>
): IsolatedFacts | null {
  let report = read(...parameters)
  return report.kind === 'facts' ? report.facts : null
}

/**
 * Creates what a process printed about its failures.
 *
 * @param early - Failures before the mark of the reach.
 * @param count - All of them.
 * @returns Its errors.
 */
function print(early: number, count: number): Pick<BunOutcome, 'errors'> {
  return { errors: { outside: null, reason: null, count, early } }
}

describe('buildIsolatedFacts', () => {
  it('gives the facts of a unit that ran to its end', () => {
    let killed = fail('suite > b', true, { occurrence: 1, hits: 5, seq: 1 })
    let report = read(
      [
        createBunTry({ covers: null, name: 'a', hits: 2 }),
        { kind: 'reached', exitCode: null, hits: 4 },
        killed.record,
        { kind: 'bail', seq: 1 },
        createBunTry({
          reached: true,
          skipped: true,
          covers: null,
          name: 'c',
          seq: 2,
        }),
        createBunEnd({ covers: null, ended: 160, total: 9 }),
      ],
      {
        cases: [
          createBunCase('a', { duration: 3 }),
          { ...killed.entry, duration: 7 },
          createBunCase('c', { outcome: 'skipped', duration: 0 }),
        ],
        ...print(0, 1),
        spawned: 60,
        code: 1,
      },
    )
    /**
     * Fields that every test of the unit has.
     */
    let shared = {
      timedOut: false,
      skipped: false,
      message: null,
      failed: false,
      mutant: 'm1',
      covers: null,
      strays: [],
      hits: 0,
    }

    expect(report).toStrictEqual({
      facts: {
        tests: [
          {
            ...shared,
            test: getTestId('/p', '/p/a.test.ts', { occurrence: 0, name: 'a' }),
            reached: false,
            duration: 3,
            hits: 2,
          },
          {
            ...shared,
            test: getTestId('/p', '/p/a.test.ts', {
              name: 'suite > b',
              occurrence: 1,
            }),
            message: 'suite > b failed',
            reached: true,
            failed: true,
            duration: 7,
            hits: 5,
          },
          {
            ...shared,
            test: getTestId('/p', '/p/a.test.ts', { occurrence: 0, name: 'c' }),
            reached: true,
            skipped: true,
            duration: 0,
          },
        ],
        incomplete: null,
        loadError: null,
        hookError: null,
        timedOut: false,
        reached: true,
        duration: 60,
        startup: 40,
        strays: [],
        hits: 9,
        unit: 2,
      },
      kind: 'facts',
    })
  })

  it.each<[string, BunRecord[], Partial<BunOutcome>]>([
    [
      'the text of a switched file changed',
      [{ file: '/p/src/b.ts', kind: 'mismatched' }, REACHED],
      {},
    ],
    [
      'the file of the mutant ran with its original text, without a reach',
      [createBunEnd({ past: ['/p/src/a.ts'] })],
      {},
    ],
    [
      'the evaluations passed the hit limit without a reach',
      [
        { kind: 'crossed', hits: 11 },
        fail('a', false).record,
        createBunEnd({ total: 11 }),
      ],
      { cases: [fail('a', false).entry], ...print(1, 1), code: 1 },
    ],
    ['the watchdog stopped it before a reach', [], { cases: null, hung: true }],
    [
      'the watchdog stopped it before a reach, after its report',
      [createBunEnd()],
      { signal: 'SIGKILL', hung: true, code: null },
    ],
    ['it ended early before a reach', [], { cases: null, code: 0 }],
    [
      'only a listener of its exit reached the mutant',
      [{ kind: 'exit', hits: 0 }, REACHED],
      { cases: null },
    ],
  ])('has no facts when %s', (_, records, fields) => {
    expect(read(records, fields)).toStrictEqual(NONE)
  })

  it('has no facts when the preload never got the unit', () => {
    let outcome = createBunOutcome([])

    expect(
      buildIsolatedFacts(outcome, {
        source: '/p/src/a.ts',
        file: '/p/a.test.ts',
        isStatic: false,
        mutant: 'm1',
        spare: false,
        quiet: true,
        root: '/p',
        unit: 0,
      }),
    ).toStrictEqual(NONE)
  })

  it('keeps the facts when the mutant was reached although its file also ran with its original text, and when only another file did', () => {
    let past = [createBunEnd({ past: ['/p/src/b.ts'] })]

    expect(
      readFacts([REACHED, createBunEnd({ past: ['/p/src/a.ts'] })]),
    ).toMatchObject({ reached: true })
    expect(readFacts(past)).toMatchObject({ reached: false })
  })

  it.each([
    [{ signal: 'SIGKILL' as const, hung: true, code: null, cases: [] }, 'hang'],
    [{ hung: true }, 'hang'],
    [{ code: 0 }, 'crash'],
    [{ signal: 'SIGSEGV' as const, code: null }, 'crash'],
  ])(
    'reads a process that hung after the reach, or ended without a whole report, as a $1: $0',
    (fields, incomplete) => {
      let facts = readFacts(
        [
          { kind: 'reached', exitCode: null, hits: 4 },
          { kind: 'crossed', hits: 11 },
        ],
        { cases: null, ...fields },
      )

      expect(facts).toMatchObject({
        reached: true,
        duration: 90,
        incomplete,
        tests: [],
        hits: 11,
      })
    },
  )

  it('has no facts, and says so, when report and records contradict each other', () => {
    expect(read([REACHED], { cases: [createBunCase('a')] })).toStrictEqual({
      reason: 'no record of the test "a", which the report has',
      kind: 'unreadable',
    })
  })

  it('runs again without a bail when the bail fired for a test that did not fail in the end', () => {
    let failing = fail('a', true)
    let killed = fail('b', true, { seq: 1 })

    expect(
      read(
        [
          REACHED,
          failing.record,
          { kind: 'bail', seq: 0 },
          killed.record,
          createBunEnd(),
        ],
        { cases: [createBunCase('a'), killed.entry], ...print(0, 1) },
      ),
    ).toStrictEqual({ kind: 'rerun' })
  })

  it.each<Partial<BunOutcome>>([
    { signal: 'SIGKILL', cases: null, hung: true, code: null },
    { cases: [createBunCase('a')], hung: true },
    { cases: null, code: 0 },
  ])(
    'runs again without a bail when no whole report tells what the bail fired for: %j',
    fields => {
      let records: BunRecord[] = [
        REACHED,
        fail('a', true).record,
        { kind: 'bail', seq: 0 },
      ]

      expect(read(records, fields)).toStrictEqual({ kind: 'rerun' })
    },
  )

  it('needs no other run for a process that hung after a report with the failure of the bail', () => {
    let killed = fail('a', true)

    expect(
      readFacts([REACHED, killed.record, { kind: 'bail', seq: 0 }], {
        cases: [killed.entry],
        ...print(0, 1),
        hung: true,
      }),
    ).toMatchObject({ incomplete: 'hang', tests: [] })
  })

  it('has no facts, and says so, when Bun printed fewer failures than its report has and one of them needs its place', () => {
    let killed = fail('a', true)
    let records = [REACHED, killed.record, createBunEnd()]

    expect(
      read(records, { cases: [killed.entry, HOOK], ...print(0, 1) }),
    ).toStrictEqual({
      reason: 'failures whose headings on standard error are missing',
      kind: 'unreadable',
    })
    expect(
      readFacts(records, { cases: [killed.entry], ...print(0, 0) }),
    ).toMatchObject({ tests: [{ reached: true, failed: true }] })
    expect(
      readFacts([createBunEnd()], { cases: [HOOK], ...print(0, 0) }),
    ).toMatchObject({ hookError: 'in a hook', reached: false })
  })

  it('gives the load error after the reach, else the first one with an unreached mutant', () => {
    let second = createBunCase('(unhandled error)', {
      outcome: 'failed',
      message: 'second',
    })
    let cases = [STRAY, second]

    expect(
      readFacts([REACHED], { cases, ...print(1, 2), code: 1 }),
    ).toMatchObject({ loadError: 'second', reached: true, strays: [] })
    expect(
      readFacts([REACHED], { cases, ...print(2, 2), code: 1 }),
    ).toMatchObject({ loadError: 'stray', reached: false })
    expect(readFacts([], { cases, ...print(2, 2), code: 1 })).toMatchObject({
      loadError: 'stray',
      reached: false,
    })
  })

  it('has no facts when the file failed to load before it reached a mutant that a test file reaches outside tests', () => {
    let fields = { cases: [STRAY], code: 1 }

    expect(
      read([REACHED], { ...fields, ...print(1, 1), input: { isStatic: true } }),
    ).toStrictEqual(NONE)
    expect(
      read([], { ...fields, ...print(1, 1), input: { isStatic: true } }),
    ).toStrictEqual(NONE)
    expect(
      readFacts([REACHED], {
        ...fields,
        ...print(0, 1),
        input: { isStatic: true },
      }),
    ).toMatchObject({ loadError: 'stray', reached: true })
  })

  it('has no facts when something failed only before the reach, outside tests', () => {
    let passed = createBunTry({ reached: true, covers: null, name: 'b' })
    let early = fail('a', false)
    let records = [early.record, REACHED, passed, createBunEnd()]

    expect(
      read(records, {
        cases: [HOOK, early.entry, createBunCase('b')],
        ...print(2, 2),
        code: 1,
      }),
    ).toStrictEqual(NONE)
    expect(
      readFacts(records, {
        cases: [early.entry, createBunCase('b')],
        ...print(1, 1),
        code: 1,
      })!.tests,
    ).toMatchObject([
      { reached: false, failed: true },
      { reached: true, failed: false },
    ])
  })

  it('leaves the tests that failed before the reach out for a mutant reached outside tests, and has no facts when nothing failed after it', () => {
    let early = fail('a', false)
    let killed = fail('b', true, { seq: 1 })
    let records = [early.record, REACHED, killed.record, createBunEnd()]
    let cases = [early.entry, killed.entry]

    expect(
      read([early.record, REACHED, createBunEnd()], {
        cases: [early.entry],
        ...print(1, 1),
        input: { isStatic: true },
      }),
    ).toStrictEqual(NONE)
    expect(
      readFacts(records, { cases, ...print(1, 2), input: { isStatic: true } })!
        .tests,
    ).toMatchObject([{ message: 'b failed', reached: true }])
  })

  it('has no facts when something failed and a mutant reached outside tests was never reached', () => {
    let early = fail('a', false)
    let fields = { input: { isStatic: true }, ...print(1, 1), code: 1 }

    expect(
      read([early.record, createBunEnd()], {
        cases: [early.entry],
        ...fields,
      }),
    ).toStrictEqual(NONE)
    expect(read([createBunEnd()], { cases: [HOOK], ...fields })).toStrictEqual(
      NONE,
    )
    expect(
      readFacts([createBunEnd()], { input: { isStatic: true } }),
    ).toMatchObject({ reached: false, tests: [] })
  })

  it('puts the tests that failed before the reach first, as concurrent tests end in any order', () => {
    let early = fail('b', false, { seq: 1 })

    expect(
      readFacts(
        [
          REACHED,
          createBunTry({ reached: true, covers: null, name: 'a' }),
          early.record,
          createBunEnd(),
        ],
        { cases: [createBunCase('a'), early.entry], ...print(0, 1), code: 1 },
      )!.tests,
    ).toMatchObject([
      { reached: false, failed: true },
      { reached: true, failed: false },
    ])
  })

  it('places a test that failed after its record, as by the teardown of a fixture, where Bun printed it', () => {
    let records = [
      createBunTry({ covers: null, name: 'a' }),
      REACHED,
      createBunEnd(),
    ]
    let cases = [fail('a', false).entry]

    expect(readFacts(records, { cases, ...print(0, 1) })!.tests).toMatchObject([
      { message: 'of the report', reached: true, failed: true },
    ])
    expect(readFacts(records, { cases, ...print(1, 1) })!.tests).toMatchObject([
      { reached: false, failed: true },
    ])
  })

  it('takes a test that reached the mutant and failed after its record for one after the reach, whatever the code printed', () => {
    expect(
      readFacts(
        [
          REACHED,
          createBunTry({ reached: true, covers: null, name: 'a' }),
          createBunEnd(),
        ],
        { cases: [fail('a', false).entry], ...print(1, 1) },
      )!.tests,
    ).toMatchObject([{ reached: true, failed: true }])
  })

  it('places a test without a record, as one whose fixture failed, where Bun printed it', () => {
    let records = [REACHED, createBunEnd()]
    let cases = [fail('a', false).entry]

    expect(readFacts(records, { cases, ...print(0, 1) })!.tests).toMatchObject([
      { message: 'of the report', reached: true, failed: true, hits: 0 },
    ])
    expect(readFacts(records, { cases, ...print(1, 1) })!.tests).toMatchObject([
      { reached: false, failed: true, hits: 0 },
    ])
  })

  it('gives the failed hooks and the strays after the reach, else all of them, and a time limit of a hook first', () => {
    let killed = fail('a', true)
    let limit = createBunCase('(unnamed)', {
      message: 'test timed out',
      outcome: 'failed',
      timedOut: true,
    })
    let early = createBunCase('(unhandled error)', {
      outcome: 'failed',
      message: 'early',
    })
    let cases = [early, HOOK, killed.entry, STRAY, HOOK, limit]
    let end = createBunEnd()

    expect(
      readFacts([REACHED, killed.record, end], { cases, ...print(2, 6) }),
    ).toMatchObject({
      hookError: 'A suite hook ran out of its time limit.',
      strays: ['stray'],
      timedOut: true,
    })
    expect(
      readFacts([killed.record, end], {
        cases: [early, HOOK, killed.entry, STRAY],
        ...print(4, 4),
      }),
    ).toMatchObject({
      strays: ['early', 'stray'],
      hookError: 'in a hook',
      timedOut: false,
    })
  })

  it('tells the time limit of a test of node:test', () => {
    let limit = fail('a', true, { timedOut: true })

    expect(
      readFacts([REACHED, limit.record, createBunEnd()], {
        cases: [limit.entry],
        ...print(0, 1),
      })!.tests,
    ).toMatchObject([{ timedOut: true, failed: true }])
  })

  it('reads another exit code or a signal without a failure as the failure of a hook', () => {
    let records = [REACHED, createBunEnd()]

    expect(readFacts(records, { code: 3 })).toMatchObject({
      hookError:
        'The test process ended with exit code 3 though no test failed.',
      timedOut: false,
      reached: true,
    })
    expect(
      readFacts(records, { signal: 'SIGTRAP', code: null })!.hookError,
    ).toBe('The test process ended with SIGTRAP though no test failed.')
    expect(readFacts(records, { code: 0 })!.hookError).toBeNull()
  })

  it('takes no exit code for the work of the mutant when the test file ends so without one, when it was set before the reach, or when a mutant that the dry run reached outside tests was not reached', () => {
    let end = createBunEnd()

    expect(
      readFacts([REACHED, end], { input: { quiet: false }, code: 3 })!
        .hookError,
    ).toBeNull()
    expect(
      read([{ kind: 'reached', exitCode: '3', hits: 1 }, end], { code: 3 }),
    ).toStrictEqual(NONE)
    expect(read([end], { input: { isStatic: true }, code: 3 })).toStrictEqual(
      NONE,
    )
    expect(readFacts([end], { code: 3 })!.reached).toBe(false)
    expect(
      readFacts([{ kind: 'reached', exitCode: '0', hits: 1 }, end], {
        code: 3,
      })!.hookError,
    ).toMatch(/exit code 3/u)
  })

  it('counts no start of a spare, and no time before the clock of the main process', () => {
    let end = createBunEnd({ ended: 90 })

    expect(
      readFacts([end], { input: { spare: true }, spawned: 60 }),
    ).toMatchObject({
      duration: 0,
      startup: 0,
    })
    expect(readFacts([end], { spawned: 101 })!.startup).toBe(0)
  })
})
