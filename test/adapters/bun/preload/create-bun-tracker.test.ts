import type { BunTask } from 'bun:test'

import diagnostics, { channel } from 'node:diagnostics_channel'
import { describe, expect, it, vi } from 'vitest'

import type { InputTracking } from '../../../../adapters/shared/types/input-tracking'
import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'
import type { BunTracker } from '../../../../adapters/bun/types/bun-tracker'
import type { BunRecord } from '../../../../adapters/bun/types/bun-record'
import type { BunUnit } from '../../../../adapters/bun/types/bun-unit'

import { createBunTracker } from '../../../../adapters/bun/preload/create-bun-tracker'
import { createTestRuntime } from '../../../helpers/create-test-runtime'
import { createBunContext } from '../../../helpers/create-bun-context'

/**
 * Error with which a skipped test ends.
 */
const SKIPPED = new Error('skipped')

/**
 * Creates the tracker of a unit with what its tests need.
 *
 * @param options - Fields of the unit that differ from those of a dry run, and
 *   what tells whether its code changed a file, by default nothing did.
 * @returns The tracker, the runtime, whose `hit` counts and gives coverage, the
 *   records it writes and the function that runs an attempt of a test.
 */
function setUp(
  options: Partial<
    Pick<BunUnit, 'nodeTest' | 'mode' | 'bail'> & Pick<InputTracking, 'writes'>
  > = {},
): {
  attempt(task: BunTask, body: () => Promise<void> | void): Promise<void>
  runtime: MutantRuntime
  records: BunRecord[]
  tracker: BunTracker
} {
  let records: BunRecord[] = []
  let time = 0
  let { writes = () => false, ...unit } = options
  let runtime = createTestRuntime({
    hit: id => {
      runtime.hits += 1
      runtime.coverage?.add(id)
      return false
    },
  })
  let tracker = createBunTracker(
    runtime,
    { nodeTest: true, bail: false, mode: 'dry', ...unit },
    {
      now: () => {
        time += 10
        return time
      },
      write: record => {
        records.push(record)
      },
      writes,
    },
  )
  return {
    attempt: (task, body) =>
      tracker.around(
        async () => {
          task.result = { ...task.result, state: 'run' }
          try {
            await body()
            task.result.state = 'pass'
          } catch (error) {
            task.result.state = error === SKIPPED ? 'skip' : 'fail'
            task.result.errors = [...(task.result.errors ?? []), error]
          }
        },
        createBunContext(task, () => {
          throw SKIPPED
        }),
      ),
    runtime,
    records,
    tracker,
  }
}

/**
 * Makes what Bun tells of a test that did not run yet.
 *
 * @param id - Name of the test in the process.
 * @param fields - Fields that differ from those of a test called `works`.
 * @returns The test.
 */
function createTask(id: string, fields: Partial<BunTask> = {}): BunTask {
  return {
    fullName: 'a.test.ts > works',
    fullTestName: 'works',
    timeout: 5000,
    name: 'works',
    retry: 0,
    id,
    ...fields,
  }
}

/**
 * Notes that the active mutant was reached.
 *
 * @param runtime - Runtime of the unit.
 * @param tracker - Tracker of its tests.
 */
function reach(runtime: MutantRuntime, tracker: BunTracker): void {
  runtime.reached = true
  tracker.reach()
}

/**
 * Throws an error, as the body of a failing test.
 *
 * @param message - Its message.
 */
function fail(message: string): void {
  throw new Error(message)
}

describe('createBunTracker', () => {
  it('gives a site to the test that runs, else to the file', async () => {
    let { runtime, records, tracker, attempt } = setUp()
    runtime.hit('outside')
    runtime.hit('outside')
    await attempt(createTask('0_1'), () => {
      runtime.hit('b')
      runtime.hit('a')
      runtime.hit('a')
    })
    runtime.hit('between')

    expect(records).toStrictEqual([
      { occurrence: 0, timeout: 5000, name: 'works', kind: 'open', seq: 0 },
      {
        covers: ['a', 'b'],
        overlapped: false,
        timedOut: false,
        reached: false,
        skipped: false,
        occurrence: 0,
        message: null,
        failed: false,
        name: 'works',
        kind: 'try',
        hits: 3,
        seq: 0,
      },
    ])
    expect(tracker.covers).toStrictEqual(new Set(['outside', 'between']))
    expect(tracker.hits).toBe(3)
    expect(tracker.opened).toBe(10)
    expect(tracker.concurrent).toBe(false)
  })

  it('counts the tests of one name and the time of the first one', async () => {
    let { records, tracker, attempt } = setUp()
    await attempt(createTask('0_1'), () => {})
    await attempt(createTask('0_2', { fullTestName: 'other' }), () => {})
    await attempt(createTask('0_3'), () => {})

    expect(records.filter(({ kind }) => kind === 'open')).toStrictEqual([
      { occurrence: 0, timeout: 5000, name: 'works', kind: 'open', seq: 0 },
      { occurrence: 0, timeout: 5000, name: 'other', kind: 'open', seq: 1 },
      { occurrence: 1, timeout: 5000, name: 'works', kind: 'open', seq: 2 },
    ])
    expect(tracker.opened).toBe(10)
  })

  it.each([
    [2 ** 31 - 2, 2 ** 31 - 2],
    [2 ** 31 - 1, 0],
    [undefined, 0],
    [0, 0],
  ])('tells the limit %d of a test as %d', async (timeout, limit) => {
    let { records, attempt } = setUp()
    await attempt(createTask('0_1', { timeout }), () => {})

    expect(records).toMatchObject([
      { timeout: limit, kind: 'open' },
      { kind: 'try' },
    ])
  })

  it('adds up the attempts of a test and tells the error of the last one', async () => {
    let { runtime, records, attempt } = setUp()
    let task = createTask('0_1', { retry: 2 })
    await attempt(task, () => {
      runtime.hit('a')
      fail('first')
    })
    await attempt(task, () => {
      runtime.hit('b')
      fail('second')
    })
    await attempt(task, () => {
      runtime.hit('b')
    })

    expect(records.filter(({ kind }) => kind === 'try')).toMatchObject([
      { message: 'first', covers: ['a'], failed: true, hits: 1, seq: 0 },
      { covers: ['a', 'b'], message: 'second', failed: true, hits: 2, seq: 0 },
      { covers: ['a', 'b'], failed: false, message: null, hits: 3, seq: 0 },
    ])
  })

  it('gives a site to every test that is open', async () => {
    let { runtime, records, tracker, attempt } = setUp()
    let release = Promise.withResolvers<undefined>()
    let first = attempt(createTask('0_1'), async () => {
      await release.promise
      runtime.hit('shared')
    })
    let second = attempt(createTask('0_2'), async () => {
      await release.promise
    })
    release.resolve(undefined)
    await Promise.all([first, second])
    await attempt(createTask('0_3'), () => {})

    expect(tracker.concurrent).toBe(true)
    expect(records.filter(({ kind }) => kind === 'try')).toMatchObject([
      { covers: ['shared'], seq: 0 },
      { covers: ['shared'], seq: 1 },
      { covers: [], seq: 2 },
    ])
  })

  it('tells the tests that ran beside another one of their name', async () => {
    let { records, attempt } = setUp()
    let release = Promise.withResolvers<undefined>()
    let other = { fullTestName: 'other', name: 'other' }
    await attempt(createTask('0_1'), () => {})
    let open = [
      attempt(createTask('0_2'), () => release.promise),
      attempt(createTask('0_3', other), () => release.promise),
      attempt(createTask('0_4'), () => release.promise),
    ]
    release.resolve(undefined)
    await Promise.all(open)
    await attempt(createTask('0_5', other), () => {})

    expect(records.filter(({ kind }) => kind === 'try')).toMatchObject([
      { overlapped: false, seq: 0 },
      { overlapped: true, seq: 1 },
      { overlapped: false, seq: 2 },
      { overlapped: true, seq: 3 },
      { overlapped: false, seq: 4 },
    ])
  })

  it.each([
    [{ fullName: 'a.test.ts', fullTestName: '', name: '' }, '(unnamed)'],
    [
      { fullName: 'a.test.ts > s', fullTestName: 's', name: '' },
      's > (unnamed)',
    ],
    [{ fullName: 'a.test.ts > ', fullTestName: '', name: '' }, ''],
    [{ fullName: 'a.test.ts > s > ', fullTestName: 's > ', name: '' }, 's > '],
  ])(
    'names a test without a title as the report does, but not one with an empty title: %j',
    async (names, name) => {
      let { records, attempt } = setUp()
      await attempt(createTask('0_1', names), () => {})

      expect(records).toMatchObject([
        { kind: 'open', name },
        { kind: 'try', name },
      ])
    },
  )

  it('knows a test whose fixtures have the names of what Bun gives', async () => {
    let { runtime, records, tracker, attempt } = setUp({
      mode: 'isolated',
      bail: true,
    })
    await attempt(createTask('0_1'), () => {
      reach(runtime, tracker)
      fail('after the reach')
    })
    let task = createTask('0_2', { fullTestName: 'other', name: 'other' })
    let context = createBunContext(task, () => {
      throw SKIPPED
    })
    Object.assign(context, { skip: 'mine', task: null })

    await expect(tracker.around(() => Promise.resolve(), context)).rejects.toBe(
      SKIPPED,
    )
    expect(records.at(-1)).toStrictEqual({ kind: 'bail', seq: 0 })
  })

  it('declares no parameter by itself, as Bun would set fixtures up for a second one', () => {
    expect(setUp().tracker.around).toHaveLength(0)
  })

  it('tells a test that ran out of its time, for which Bun has no error', async () => {
    let { records, tracker } = setUp()
    let task = createTask('0_1')
    await tracker.around(() => {
      task.result = { state: 'fail' }
      return Promise.resolve()
    }, createBunContext(task))

    expect(records.at(-1)).toMatchObject({
      timedOut: false,
      message: null,
      failed: true,
      kind: 'try',
    })
  })

  it('tells a test that skipped itself', async () => {
    let { records, attempt } = setUp()
    await attempt(createTask('0_1'), () => {
      throw SKIPPED
    })

    expect(records.at(-1)).toMatchObject({
      message: null,
      failed: false,
      skipped: true,
    })
  })

  it('ends a test whose hooks reject through mootant', async () => {
    let { records, tracker } = setUp()

    await expect(
      tracker.around(
        () => Promise.reject(new Error('from a hook')),
        createBunContext(createTask('0_1')),
      ),
    ).rejects.toThrow('from a hook')
    expect(records.at(-1)).toMatchObject({ failed: false, kind: 'try' })
  })

  it('collects no coverage and opens no test in an isolated unit', async () => {
    let { runtime, records, tracker, attempt } = setUp({ mode: 'isolated' })
    runtime.hit('outside')
    await attempt(createTask('0_1'), () => {
      runtime.hit('a')
    })

    expect(runtime.coverage).toBeNull()
    expect(tracker.covers).toBeNull()
    expect(tracker.opened).toBeNull()
    expect(records).toMatchObject([{ covers: null, kind: 'try', hits: 1 }])
  })

  it('tells a failure from before the reach', async () => {
    let { runtime, records, tracker, attempt } = setUp({ mode: 'isolated' })
    await attempt(createTask('0_1'), () => {
      fail('before any reach')
    })
    let task = createTask('0_2')
    await attempt(task, async () => {
      task.result!.state = 'fail'
      task.result!.errors = [new Error('own')]
      await Promise.resolve()
      reach(runtime, tracker)
      fail('teardown')
    })
    await attempt(createTask('0_3'), () => {
      fail('after the reach')
    })
    await attempt(createTask('0_4'), () => {})

    expect(records).toMatchObject([
      { message: 'before any reach', reached: false, failed: true },
      { reached: false, message: 'own', failed: true },
      { message: 'after the reach', reached: true, failed: true },
      { failed: false, reached: true },
    ])
  })

  it('tells it for each of the tests that run as another one reaches the mutant', async () => {
    let { runtime, records, tracker, attempt } = setUp({ mode: 'isolated' })
    let release = Promise.withResolvers<undefined>()
    let task = createTask('0_1')
    let first = attempt(task, async () => {
      task.result!.state = 'fail'
      task.result!.errors = [new Error('own')]
      await release.promise
      fail('teardown')
    })
    let second = attempt(createTask('0_2'), () => {
      reach(runtime, tracker)
      release.resolve(undefined)
      fail('for the mutant')
    })
    await Promise.all([first, second])

    expect(records).toHaveLength(2)
    expect(records).toContainEqual(
      expect.objectContaining({ reached: false, message: 'own', seq: 0 }),
    )
    expect(records).toContainEqual(
      expect.objectContaining({ reached: true, seq: 1 }),
    )
  })

  it.each<
    [
      string,
      {
        nodeTest?: boolean
        places: boolean[]
        reachIn?: number
        type?: string
      },
    ]
  >([
    [
      'before the reach when node:test tells of it there, in the next attempt too, as it runs no subtest again',
      { places: [false, false] },
    ],
    [
      'before the reach when a subtest failed in the attempt before',
      { places: [false, false], reachIn: 1 },
    ],
    [
      'after the reach in the attempt after one that failed by itself',
      { type: 'testCodeFailure', places: [false, true] },
    ],
    [
      'after the reach in the attempt that reached, after one that failed by itself',
      { type: 'testCodeFailure', places: [false, true], reachIn: 1 },
    ],
    [
      'after the reach when the unit does not listen to node:test',
      { places: [true, true], nodeTest: false },
    ],
  ])('places a failure %s', async (_, input) => {
    let { type = 'subtestsFailed', nodeTest = true, reachIn = 0 } = input
    let { runtime, records, tracker, attempt } = setUp({
      mode: 'isolated',
      nodeTest,
    })
    let error = channel('tracing:node.test:error')
    let failure = Object.assign(new Error('failed'), { failureType: type })
    let task = createTask('0_1', { retry: 1 })

    /**
     * Fails in an attempt, after the reach if that is the one.
     *
     * @param index - Position of the attempt.
     */
    function run(index: number): void {
      if (index === reachIn) {
        reach(runtime, tracker)
      }
      throw failure
    }

    error.publish({ name: 'early' })
    await attempt(task, () => {
      error.publish({ name: 'works' })
      run(0)
    })
    await attempt(task, () => {
      run(1)
    })

    expect(records).toMatchObject(
      input.places.map(reached => ({ failed: true, kind: 'try', reached })),
    )
  })

  it('listens to node:test as the process starts it, past what a test puts there', async () => {
    let { subscribe } = diagnostics
    let { tracker, attempt } = setUp()
    let replaced = vi.spyOn(diagnostics, 'subscribe')
    await attempt(createTask('0_1'), () => {
      channel('tracing:node.test:start').publish({ name: 'works' })
    })

    expect(tracker.nodeTest).toBe(true)
    expect(replaced).not.toHaveBeenCalled()

    replaced.mockRestore()

    expect(diagnostics.subscribe).toBe(subscribe)
  })

  it('knows in a dry run whether tests of node:test ran and none told of a failure', async () => {
    let start = channel('tracing:node.test:start')
    let silent = setUp()
    start.publish({ name: 'too early' })
    await silent.attempt(createTask('0_1'), () => {})

    expect(silent.tracker.nodeTest).toBe(false)

    let used = setUp()
    await used.attempt(createTask('0_1'), () => {
      start.publish({ name: 'works' })
    })

    expect(used.tracker.nodeTest).toBe(true)

    await used.attempt(createTask('0_2'), () => {
      channel('tracing:node.test:error').publish({ name: 'todo' })
    })

    expect(used.tracker.nodeTest).toBe(false)

    await used.attempt(createTask('0_3'), () => {
      start.publish({ name: 'next' })
    })

    expect(used.tracker.nodeTest).toBe(false)
  })

  it('forgets the failure of an earlier attempt', async () => {
    let { runtime, records, tracker, attempt } = setUp({ mode: 'isolated' })
    let task = createTask('0_1', { retry: 1 })
    await attempt(task, () => {
      task.result!.state = 'fail'
      reach(runtime, tracker)
      fail('first')
    })
    await attempt(task, () => {
      fail('second')
    })

    expect(records).toMatchObject([
      { message: 'first', reached: false },
      { message: 'second', reached: true },
    ])
  })

  it('skips the later tests once one failed for the mutant with no attempt left', async () => {
    let { runtime, records, tracker, attempt } = setUp({
      mode: 'isolated',
      bail: true,
    })
    let body = vi.fn<() => void>()
    await attempt(createTask('0_0'), () => {
      fail('before the reach')
    })
    let task = createTask('0_1', { retry: 1 })
    await attempt(task, () => {
      reach(runtime, tracker)
      fail('first')
    })
    task.result!.retryCount = 1
    await attempt(task, () => {
      fail('second')
    })
    await attempt(task, () => {
      fail('once more')
    })

    await expect(attempt(createTask('0_2'), body)).rejects.toBe(SKIPPED)
    expect(body).not.toHaveBeenCalled()
    expect(records.map(({ kind }) => kind)).toStrictEqual([
      'try',
      'try',
      'try',
      'bail',
      'try',
    ])
    expect(records[3]).toStrictEqual({ kind: 'bail', seq: 1 })
  })

  it('tells of the bail at the first failure when Bun repeats no test', async () => {
    let { runtime, records, tracker, attempt } = setUp({
      mode: 'isolated',
      bail: true,
    })
    await attempt(createTask('0_1', { retry: undefined }), () => {
      reach(runtime, tracker)
      fail('for the mutant')
    })

    expect(records.at(-1)).toStrictEqual({ kind: 'bail', seq: 0 })
  })

  it('goes on after a test that passed with the mutant and one that failed before it', async () => {
    let { runtime, records, tracker, attempt } = setUp({
      mode: 'isolated',
      bail: true,
    })
    let task = createTask('0_1')
    await attempt(task, () => {
      task.result!.state = 'fail'
      reach(runtime, tracker)
      fail('own')
    })
    await attempt(createTask('0_2'), () => {})
    await attempt(createTask('0_3'), () => {})

    expect(records).toMatchObject([
      { reached: false, failed: true, kind: 'try' },
      { reached: true, failed: false, kind: 'try' },
      { reached: true, failed: false, kind: 'try' },
    ])
  })

  it('runs the later tests of a unit whose code changed a file, as they may put it back for the next one', async () => {
    let changed = false
    let { runtime, records, tracker, attempt } = setUp({
      writes: () => changed,
      mode: 'isolated',
      bail: true,
    })
    await attempt(createTask('0_1'), () => {
      reach(runtime, tracker)
      changed = true
      fail('for the mutant')
    })
    await attempt(createTask('0_2'), () => {})

    expect(records.map(({ kind }) => kind)).toStrictEqual(['try', 'try'])
  })

  it('goes on after a bail once a hook that ran later changed a file', async () => {
    let changed = false
    let { runtime, tracker, attempt } = setUp({
      writes: () => changed,
      mode: 'isolated',
      bail: true,
    })
    let body = vi.fn<() => void>()
    await attempt(createTask('0_1'), () => {
      reach(runtime, tracker)
      fail('for the mutant')
    })

    await expect(attempt(createTask('0_2'), body)).rejects.toBe(SKIPPED)

    changed = true
    await attempt(createTask('0_3'), body)

    expect(body).toHaveBeenCalledExactlyOnceWith()
  })

  it('runs every test without a bail', async () => {
    let { runtime, records, tracker, attempt } = setUp({ mode: 'isolated' })
    await attempt(createTask('0_1'), () => {
      reach(runtime, tracker)
      fail('for the mutant')
    })
    await attempt(createTask('0_2'), () => {})

    expect(records.map(({ kind }) => kind)).toStrictEqual(['try', 'try'])
  })
})
