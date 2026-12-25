import { describe, expect, it } from 'vitest'

import type { BunRecord } from '../../../adapters/bun/types/bun-record'

import { createBunOutcome } from '../../helpers/create-bun-outcome'
import { readBunRun } from '../../../adapters/bun/read-bun-run'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunTry } from '../../helpers/create-bun-try'

/**
 * Record of the test file, which every process that ran it has.
 */
const LOAD: BunRecord = { file: '/p/a.test.ts', kind: 'load' }

/**
 * Errors that Bun printed, with one outside tests.
 */
const OUTSIDE = {
  outside: 'Cannot find module',
  reason: 'error: x',
  early: 1,
  count: 1,
}

describe('readBunRun', () => {
  it('lists the tests and those of them that failed', () => {
    let run = readBunRun(
      createBunOutcome(
        [
          LOAD,
          createBunTry({ name: 'a' }),
          createBunTry({ name: 'b', seq: 1 }),
        ],
        {
          cases: [
            createBunCase('a'),
            createBunCase('b', { outcome: 'failed' }),
            createBunCase('(unnamed)', { outcome: 'failed' }),
          ],
          code: 1,
        },
      ),
      '/p/a.test.ts',
    )

    expect(run.tests.map(test => test.name)).toStrictEqual([
      'a',
      'b',
      '(unnamed)',
    ])
    expect(run.failures).toStrictEqual(run.tests.slice(1))
    expect(run).toMatchObject({ unloaded: false, odd: null })
  })

  it('adds the error outside tests that only the exit code and the output tell', () => {
    expect(
      readBunRun(
        createBunOutcome([LOAD], { errors: OUTSIDE, code: 1 }),
        '/p/a.test.ts',
      ),
    ).toMatchObject({
      failures: [
        {
          message: 'Cannot find module',
          name: '(unhandled error)',
          outcome: 'failed',
          kind: 'error',
          live: null,
        },
      ],
      unloaded: true,
      odd: null,
    })
  })

  it.each([
    [
      'another failure in the report',
      {
        cases: [createBunCase('(unhandled error)', { outcome: 'failed' })],
        code: 1,
      },
      1,
    ],
    ['the exit code 0', { cases: [], code: 0 }, 0],
    ['a report that is not whole', { cases: null, code: 1 }, 0],
  ])('adds none beside %s', (_, fields, count) => {
    let run = readBunRun(
      createBunOutcome([LOAD], { errors: OUTSIDE, ...fields }),
      '/p/a.test.ts',
    )

    expect(run.failures).toHaveLength(count)
    expect(run.odd).toBeNull()
  })

  it.each<[string, BunRecord[]]>([
    [
      'the hook that switches modules was not asked for the test file',
      [{ file: '/p/setup.ts', kind: 'load' }, createBunTry({ name: 'a' })],
    ],
    ['no record of the test "a", which the report has', [LOAD]],
    [
      'no test "outer > b" in the report, which ran',
      [
        LOAD,
        createBunTry({ name: 'a' }),
        createBunTry({ name: 'outer > b', seq: 1 }),
      ],
    ],
  ])('says what does not agree: %s', (odd, records) => {
    expect(
      readBunRun(
        createBunOutcome(records, { cases: [createBunCase('a')] }),
        '/p/a.test.ts',
      ).odd,
    ).toBe(odd)
  })

  it('misses no record of a test that failed before its hook, as in a fixture', () => {
    expect(
      readBunRun(
        createBunOutcome([LOAD], {
          cases: [createBunCase('a', { outcome: 'failed' })],
          code: 1,
        }),
        '/p/a.test.ts',
      ).odd,
    ).toBeNull()
  })

  it('does not miss the hook where a preload failed and a hook of the preloads too, which Bun still runs', () => {
    let hook = createBunCase('(unnamed)', { outcome: 'failed' })
    let error = createBunCase('(unhandled error)', { outcome: 'failed' })

    expect(
      readBunRun(
        createBunOutcome([], { cases: [error, hook], code: 1 }),
        '/p/a.test.ts',
      ),
    ).toMatchObject({ unloaded: true, odd: null })
    expect(
      readBunRun(
        createBunOutcome([LOAD], { cases: [error, hook], code: 1 }),
        '/p/a.test.ts',
      ),
    ).toMatchObject({ unloaded: false, odd: null })
    expect(
      readBunRun(
        createBunOutcome([], { cases: [hook], code: 1 }),
        '/p/a.test.ts',
      ),
    ).toMatchObject({
      odd: 'the hook that switches modules was not asked for the test file',
      unloaded: false,
    })
  })

  it('does not miss the hook where only errors outside tests are, as from a preload before the test file', () => {
    let errors = [createBunCase('(unhandled error)', { outcome: 'failed' })]

    expect(
      readBunRun(
        createBunOutcome([], { cases: errors, code: 1 }),
        '/p/a.test.ts',
      ),
    ).toMatchObject({ unloaded: true, odd: null })
  })

  it('misses it in a report without a case', () => {
    expect(readBunRun(createBunOutcome([]), '/p/a.test.ts')).toMatchObject({
      odd: 'the hook that switches modules was not asked for the test file',
      unloaded: false,
    })
  })
})
