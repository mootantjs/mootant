import type { MockInstance, Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import type { EventHub, HubEvent } from '../../../cli/ui/create-event-hub'
import type { LiveRunEvent } from '../../../types/html/live-run-event'
import type { RunOutcome } from '../../../types/cli/run-outcome'
import type { LiveState } from '../../../types/html/live-state'
import type { RunEvent } from '../../../types/run/run-event'
import type { LiveRun } from '../../../types/cli/live-run'

import { createRunController } from '../../../cli/ui/create-run-controller'
import { createRunResult } from '../../helpers/create-run-result'

/**
 * Command line of the runs, unless a test names another.
 */
const COMMAND = 'mootant run src'

/**
 * Run that a test started and ends when it wants.
 */
interface StartedRun {
  /**
   * Ends the run and waits until the pages got how it ended.
   *
   * @param outcome - How the run ended.
   */
  end(outcome: RunOutcome): Promise<void>

  /**
   * Controller and listener of events that the run got.
   */
  live: LiveRun
}

/**
 * Hub whose functions record what the controller sends to the pages.
 */
type FakeHub = { [Key in keyof EventHub]: Mock<EventHub[Key]> }

/**
 * Controller of the runs a test drives.
 */
type RunController = ReturnType<typeof createRunController>

/**
 * Starts a run that goes until the test ends it.
 *
 * @param runs - Controller that starts the run.
 * @param command - Command line of the run.
 * @returns What the run got, and a function that ends it.
 */
function startRun(runs: RunController, command = COMMAND): StartedRun {
  let outcome = Promise.withResolvers<RunOutcome>()
  let given: LiveRun[] = []
  let started = runs.start(command, live => {
    given.push(live)
    return outcome.promise
  })
  if (!started) {
    throw new Error('A run goes already.')
  }
  return {
    async end(result) {
      outcome.resolve(result)
      await runs.settled()
    },
    live: given[0]!,
  }
}

/**
 * Builds the `state` event the pages get.
 *
 * @param fields - Fields that differ from the state before the first run: idle,
 *   with neither a command nor a report.
 * @returns Event with every field of the state set.
 */
function createState(fields: Partial<LiveState> = {}): HubEvent {
  let state: LiveState = {
    status: 'idle',
    elapsed: null,
    outcome: null,
    message: null,
    command: null,
    report: 0,
    run: 0,
    ...fields,
  }
  return { name: 'state', data: state }
}

/**
 * Builds the start of a run of the test runner with two units.
 *
 * @param round - Number of the run among the batch runs, from 1.
 * @returns The event.
 */
function createRunStart(round: number): RunEvent {
  return {
    kind: 'run-start',
    chains: [0, 1],
    costs: [5, 6],
    confirming: 0,
    survivors: 0,
    run: 'batch',
    retrying: 0,
    workers: 2,
    mutants: 6,
    units: 2,
    round,
  }
}

/**
 * Tells whether a promise has settled once the event loop has turned.
 *
 * @param promise - Promise to look at.
 * @returns Whether it settled.
 */
async function isSettled(promise: Promise<void>): Promise<boolean> {
  let settled = false
  void promise.then(() => {
    settled = true
  })
  await new Promise(resolve => {
    setImmediate(resolve)
  })
  return settled
}

/**
 * Creates a hub that records the events of the pages.
 *
 * @returns Hub with a spy for each function.
 */
function createHub(): FakeHub {
  return {
    close: vi.fn<EventHub['close']>(),
    send: vi.fn<EventHub['send']>(),
    add: vi.fn<EventHub['add']>(),
  }
}

/**
 * Builds the `run` event the pages get for an event of the first run.
 *
 * @param event - What the run reported.
 * @param time - Milliseconds from the start of the run to the event.
 * @returns Event with the stamped event of the run.
 */
function createRunEvent(event: RunEvent, time: number): HubEvent {
  let entry: LiveRunEvent = { run: 1, event, time }
  return { data: entry, name: 'run' }
}

describe('createRunController', () => {
  let clock: MockInstance<() => number>
  let hub: FakeHub

  beforeEach(() => {
    clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
    hub = createHub()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('tells a page that connects before the first run only that nothing goes', async () => {
    let runs = createRunController(hub)

    expect(runs.first()).toStrictEqual([createState()])
    expect(runs.report()).toBe(0)
    expect(runs.stop()).toBe(false)

    await expect(runs.settled()).resolves.toBeUndefined()

    expect(hub.send).not.toHaveBeenCalled()
  })

  it('starts one run at a time, each with an abort controller of its own', async () => {
    let runs = createRunController(hub)
    let first = startRun(runs)
    let refused = vi.fn<(live: LiveRun) => Promise<RunOutcome>>()

    expect(first.live).toStrictEqual({
      controller: expect.any(AbortController) as unknown,
      onProgress: expect.any(Function) as unknown,
    })
    expect(runs.start('mootant run src/cart.ts', refused)).toBe(false)
    expect(refused).not.toHaveBeenCalled()
    expect(hub.send).toHaveBeenCalledExactlyOnceWith(
      createState({ status: 'running', command: COMMAND, elapsed: 0, run: 1 }),
    )

    await first.end({ kind: 'stopped' })
    let second = startRun(runs, 'mootant run src/cart.ts')

    expect(second.live.controller).not.toBe(first.live.controller)
    expect(hub.send.mock.calls).toStrictEqual([
      [
        createState({
          status: 'running',
          command: COMMAND,
          elapsed: 0,
          run: 1,
        }),
      ],
      [createState({ outcome: 'stopped', command: COMMAND, run: 1 })],
      [
        createState({
          command: 'mootant run src/cart.ts',
          outcome: 'stopped',
          status: 'running',
          elapsed: 0,
          run: 2,
        }),
      ],
    ])
  })

  it('asks the run that goes to end once and tells the pages it stops', async () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    let abort = vi.spyOn(run.live.controller, 'abort')
    hub.send.mockClear()

    expect(runs.stop()).toBe(true)
    expect(runs.stop()).toBe(true)
    expect(abort).toHaveBeenCalledExactlyOnceWith()
    expect(run.live.controller.signal.aborted).toBe(true)
    expect(hub.send).toHaveBeenCalledExactlyOnceWith(
      createState({ status: 'stopping', command: COMMAND, elapsed: 0, run: 1 }),
    )
    expect(runs.first()).toStrictEqual([
      createState({ status: 'stopping', command: COMMAND, elapsed: 0, run: 1 }),
    ])

    await run.end({ kind: 'stopped' })

    expect(runs.stop()).toBe(false)
    expect(hub.send.mock.calls.at(-1)).toStrictEqual([
      createState({ outcome: 'stopped', command: COMMAND, run: 1 }),
    ])
  })

  it('tells the time since the start of the run only while it goes', async () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    clock.mockReturnValue(1250.6)

    expect(runs.first()).toStrictEqual([
      createState({
        status: 'running',
        command: COMMAND,
        elapsed: 251,
        run: 1,
      }),
    ])

    await run.end({ kind: 'stopped' })

    expect(runs.first()).toStrictEqual([
      createState({ outcome: 'stopped', command: COMMAND, run: 1 }),
    ])
  })

  it('sends each event of the run to the pages with its time from the start', () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    hub.send.mockClear()
    clock.mockReturnValue(1040.4)
    run.live.onProgress({ kind: 'dry-start', files: 2 })
    clock.mockReturnValue(1100.6)
    run.live.onProgress({ kind: 'unit-end', duration: 12, unit: null })

    expect(hub.send.mock.calls).toStrictEqual([
      [createRunEvent({ kind: 'dry-start', files: 2 }, 40)],
      [createRunEvent({ kind: 'unit-end', duration: 12, unit: null }, 101)],
    ])
  })

  it('keeps what the tests write from the pages', () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    hub.send.mockClear()
    run.live.onProgress({
      file: 'test/cart.test.ts',
      text: 'token=secret\n',
      kind: 'output',
    })

    expect(hub.send).not.toHaveBeenCalled()
    expect(runs.first()).toStrictEqual([
      createState({ status: 'running', command: COMMAND, elapsed: 0, run: 1 }),
    ])
  })

  it('drops the events of a run that ended', async () => {
    let runs = createRunController(hub)
    let first = startRun(runs)
    await first.end({ kind: 'stopped' })
    first.live.onProgress({ message: 'After its end.', kind: 'note' })
    startRun(runs)
    first.live.onProgress({ message: 'During the next run.', kind: 'note' })

    expect(hub.send.mock.calls.map(([event]) => event.name)).toStrictEqual([
      'state',
      'state',
      'state',
    ])
    expect(runs.first()).toStrictEqual([
      createState({
        outcome: 'stopped',
        status: 'running',
        command: COMMAND,
        elapsed: 0,
        run: 2,
      }),
    ])
  })

  it('gives a page that connects during a run the events it needs to show the progress', () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    let events: RunEvent[] = [
      { kind: 'mutants', ignored: 1, total: 6, files: 1 },
      { kind: 'dry-start', files: 1 },
      { kind: 'unit-end', duration: 5, unit: null },
      { message: 'Tests to check without mutants.', kind: 'dry-again' },
      { kind: 'unit-end', duration: 6, unit: null },
      { kind: 'dry-end', duration: 11, tests: 3 },
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      createRunStart(1),
      { kind: 'unit-end', duration: 2, unit: 0 },
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 1, error: 0 },
      { message: 'A test is not repeatable.', kind: 'note' },
      { kind: 'unit-end', duration: 3, unit: 1 },
      createRunStart(2),
      { kind: 'unit-end', duration: 4, unit: 0 },
      { kind: 'output', text: 'log\n', file: null },
    ]
    for (let [index, event] of events.entries()) {
      clock.mockReturnValue(1000 + index * 10)
      run.live.onProgress(event)
    }

    expect(
      hub.send.mock.calls.filter(([event]) => event.name === 'run'),
    ).toHaveLength(14)
    expect(runs.first()).toStrictEqual([
      createState({
        status: 'running',
        command: COMMAND,
        elapsed: 140,
        run: 1,
      }),
      createRunEvent(events[0]!, 0),
      createRunEvent(events[9]!, 90),
      createRunEvent(events[10]!, 100),
      createRunEvent(events[12]!, 120),
      createRunEvent(events[13]!, 130),
    ])
  })

  it('gives a page that connects during the type check no units of the run before it', () => {
    let runs = createRunController(hub)
    let run = startRun(runs)
    let events: RunEvent[] = [
      { kind: 'mutants', ignored: 0, total: 6, files: 1 },
      createRunStart(1),
      { kind: 'unit-end', duration: 2, unit: 0 },
      { kind: 'verdicts', survived: 2, timeout: 0, killed: 4, error: 0 },
      { kind: 'typecheck-start', mutants: 2 },
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 4, error: 0 },
    ]
    for (let [index, event] of events.entries()) {
      clock.mockReturnValue(1000 + index * 10)
      run.live.onProgress(event)
    }

    expect(runs.first()).toStrictEqual([
      createState({
        status: 'running',
        command: COMMAND,
        elapsed: 50,
        run: 1,
      }),
      createRunEvent(events[0]!, 0),
      createRunEvent(events[4]!, 40),
      createRunEvent(events[5]!, 50),
    ])
  })

  it('counts a task that rejects or throws as a failed run with its message', async () => {
    let runs = createRunController(hub)

    expect(
      runs.start(COMMAND, () =>
        Promise.reject(
          new Error('Tests fail without mutants; fix them first.'),
        ),
      ),
    ).toBe(true)

    await runs.settled()

    expect(runs.first()).toStrictEqual([
      createState({
        message: 'Tests fail without mutants; fix them first.',
        outcome: 'failed',
        command: COMMAND,
        run: 1,
      }),
    ])
    expect(
      runs.start(COMMAND, () => {
        throw new Error('No file matches "nope".')
      }),
    ).toBe(true)

    await runs.settled()

    expect(runs.first()).toStrictEqual([
      createState({
        message: 'No file matches "nope".',
        outcome: 'failed',
        command: COMMAND,
        run: 2,
      }),
    ])
    expect(runs.report()).toBe(0)
  })

  it('tells why the last run failed until another run ends', async () => {
    let runs = createRunController(hub)
    let failed = startRun(runs, 'mootant run src --mutant nope')
    await failed.end({ message: 'Unknown mutant id "nope".', kind: 'failed' })
    let next = startRun(runs)

    expect(runs.first()).toStrictEqual([
      createState({
        message: 'Unknown mutant id "nope".',
        outcome: 'failed',
        status: 'running',
        command: COMMAND,
        elapsed: 0,
        run: 2,
      }),
    ])

    await next.end({ kind: 'stopped' })

    expect(runs.first()).toStrictEqual([
      createState({ outcome: 'stopped', command: COMMAND, run: 2 }),
    ])
  })

  it('numbers the reports of the runs that end with a result and tells the pages before the state', async () => {
    let runs = createRunController(hub)
    let result = createRunResult()
    let first = startRun(runs)
    hub.send.mockClear()
    await first.end({ kind: 'done', result })

    expect(hub.send.mock.calls).toStrictEqual([
      [{ data: { report: 1 }, name: 'report' }],
      [createState({ command: COMMAND, outcome: 'done', report: 1, run: 1 })],
    ])
    expect(runs.report()).toBe(1)

    let stopped = startRun(runs, 'mootant run src --mutant surv')
    hub.send.mockClear()
    await stopped.end({ kind: 'stopped' })
    let failed = startRun(runs)
    await failed.end({ message: 'Unknown mutant id "nope".', kind: 'failed' })

    expect(hub.send.mock.calls).toStrictEqual([
      [
        createState({
          command: 'mootant run src --mutant surv',
          outcome: 'stopped',
          report: 1,
          run: 2,
        }),
      ],
      [
        createState({
          outcome: 'stopped',
          status: 'running',
          command: COMMAND,
          elapsed: 0,
          report: 1,
          run: 3,
        }),
      ],
      [
        createState({
          message: 'Unknown mutant id "nope".',
          outcome: 'failed',
          command: COMMAND,
          report: 1,
          run: 3,
        }),
      ],
    ])
    expect(runs.report()).toBe(1)

    let last = startRun(runs)
    hub.send.mockClear()
    await last.end({ kind: 'done', result })

    expect(hub.send.mock.calls).toStrictEqual([
      [{ data: { report: 2 }, name: 'report' }],
      [createState({ command: COMMAND, outcome: 'done', report: 2, run: 4 })],
    ])
    expect(runs.report()).toBe(2)
  })

  it('settles once the run that goes ended and the pages got how', async () => {
    let runs = createRunController(hub)
    let outcome = Promise.withResolvers<RunOutcome>()
    runs.start(COMMAND, () => outcome.promise)
    let settled = runs.settled()

    await expect(isSettled(settled)).resolves.toBe(false)

    outcome.resolve({ kind: 'stopped' })

    await expect(settled).resolves.toBeUndefined()

    expect(hub.send.mock.calls.at(-1)).toStrictEqual([
      createState({ outcome: 'stopped', command: COMMAND, run: 1 }),
    ])
  })
})
