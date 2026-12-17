import type { Mock } from 'vitest'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TimeEstimator } from '../../../../cli/create-time-estimator'
import type { LiveProgress } from '../../../../types/html/live-progress'
import type { RunEvent } from '../../../../types/run/run-event'

import { applyRunEvent } from '../../../../cli/html/client/apply-run-event'
import { createTimeEstimator } from '../../../../cli/create-time-estimator'

vi.mock(import('../../../../cli/create-time-estimator'), () => ({
  createTimeEstimator: vi.fn<typeof createTimeEstimator>(),
}))

/**
 * Estimate of the time left whose methods record their calls.
 */
type FakeEstimator = { [Key in keyof TimeEstimator]: Mock<TimeEstimator[Key]> }

/**
 * Start of a run of the test runner.
 */
type RunStart = Extract<RunEvent, { kind: 'run-start' }>

/**
 * Builds the start of an isolated round whose units cost a second each and take
 * turns in three test files.
 *
 * @param fields - Fields that differ from the first round of 12 mutants in 30
 *   units.
 * @returns The event.
 */
function startRun(fields: Partial<RunStart> = {}): RunStart {
  let units = fields.units ?? 30
  return {
    chains: Array.from({ length: units }, (_, index) => index % 3),
    costs: Array.from({ length: units }, () => 1000),
    kind: 'run-start',
    run: 'isolated',
    confirming: 0,
    survivors: 0,
    retrying: 0,
    mutants: 12,
    workers: 2,
    round: 1,
    ...fields,
    units,
  }
}

/**
 * Builds the progress of a run before its first event, as the live page starts
 * it.
 *
 * @returns Progress; a fresh object on every call.
 */
function createProgress(): LiveProgress {
  return {
    label: 'preparing',
    estimator: null,
    verdicts: null,
    total: null,
    note: null,
    started: 0,
    done: 0,
  }
}

/**
 * Builds an estimate of the time left that records its calls and knows no time
 * left.
 *
 * @returns The estimate.
 */
function createEstimator(): FakeEstimator {
  return {
    left: vi.fn<TimeEstimator['left']>(() => null),
    end: vi.fn<TimeEstimator['end']>(),
  }
}

describe('applyRunEvent', () => {
  afterEach(() => {
    vi.mocked(createTimeEstimator).mockReset()
  })

  it('names the mutants it prepares', () => {
    let progress = createProgress()
    applyRunEvent(
      progress,
      { kind: 'mutants', ignored: 0, total: 1, files: 1 },
      5,
    )

    expect(progress).toStrictEqual({
      ...createProgress(),
      label: 'preparing 1 mutant',
    })
    applyRunEvent(
      progress,
      { kind: 'mutants', ignored: 2, total: 569, files: 40 },
      9,
    )

    expect(progress.label).toBe('preparing 569 mutants')
  })

  it.each<{ event: RunEvent; label: string }>([
    { event: { kind: 'dry-start', files: 4 }, label: 'dry run' },
    {
      event: { kind: 'dry-end', duration: 2000, tests: 12 },
      label: 'planning',
    },
    {
      event: { kind: 'typecheck-start', mutants: 2 },
      label: 'checking types of 2 survivors',
    },
  ])(
    'starts the phase $label afresh on $event.kind, keeping the counts and the note',
    ({ event, label }) => {
      let progress: LiveProgress = {
        verdicts: { survived: 1, timeout: 0, killed: 2, error: 0 },
        note: '2 tests are not repeatable.',
        estimator: createEstimator(),
        label: 'testing 12 mutants',
        started: 100,
        total: 30,
        done: 30,
      }
      applyRunEvent(progress, event, 700)

      expect(progress).toStrictEqual({
        verdicts: { survived: 1, timeout: 0, killed: 2, error: 0 },
        note: '2 tests are not repeatable.',
        estimator: null,
        started: 700,
        total: null,
        done: 0,
        label,
      })
    },
  )

  it('counts the test files of the dry run, which has no estimate', () => {
    let progress = createProgress()
    applyRunEvent(progress, { kind: 'dry-start', files: 4 }, 100)
    applyRunEvent(
      progress,
      { kind: 'unit-end', duration: null, unit: null },
      300,
    )
    applyRunEvent(progress, { kind: 'unit-end', duration: 80, unit: null }, 400)

    expect(progress).toStrictEqual({
      ...createProgress(),
      label: 'dry run',
      started: 100,
      done: 2,
    })
  })

  it('starts a run of the test runner with its name, units and estimate of the time left, keeping the counts and the note', () => {
    let estimator = createEstimator()
    vi.mocked(createTimeEstimator).mockReturnValue(estimator)
    let progress: LiveProgress = {
      verdicts: { survived: 3, timeout: 0, killed: 9, error: 0 },
      note: '2 tests are not repeatable.',
      estimator: createEstimator(),
      label: 'testing 12 mutants',
      started: 300,
      total: 30,
      done: 30,
    }
    let event = startRun({ survivors: 3, mutants: 3, units: 9, round: 2 })
    applyRunEvent(progress, event, 500)

    expect(createTimeEstimator).toHaveBeenCalledExactlyOnceWith(event, 500)
    expect(progress).toStrictEqual({
      verdicts: { survived: 3, timeout: 0, killed: 9, error: 0 },
      label: 'testing 3 survivors with more test files',
      note: '2 tests are not repeatable.',
      started: 500,
      estimator,
      total: 9,
      done: 0,
    })
  })

  it('feeds the ends of the units of a run to its estimate', () => {
    let estimator = createEstimator()
    vi.mocked(createTimeEstimator).mockReturnValue(estimator)
    let progress = createProgress()
    let first: RunEvent = { kind: 'unit-end', duration: 120, unit: 4 }
    let second: RunEvent = { kind: 'unit-end', duration: null, unit: null }
    applyRunEvent(progress, startRun(), 500)
    applyRunEvent(progress, first, 900)
    applyRunEvent(progress, second, 1300)

    expect(progress.done).toBe(2)
    expect(estimator.end.mock.calls).toStrictEqual([
      [first, 900],
      [second, 1300],
    ])
    expect(estimator.left).not.toHaveBeenCalled()
  })

  it('takes the counts of the decided mutants without the kind of the event', () => {
    let progress = createProgress()
    applyRunEvent(
      progress,
      { kind: 'verdicts', survived: 14, killed: 120, timeout: 2, error: 1 },
      800,
    )

    expect(progress).toStrictEqual({
      ...createProgress(),
      verdicts: { survived: 14, killed: 120, timeout: 2, error: 1 },
    })
  })

  it.each<{ event: RunEvent; note: string }>([
    {
      event: { message: '2 tests are not repeatable.', kind: 'note' },
      note: '2 tests are not repeatable.',
    },
    {
      event: {
        message: 'Checking 3 tests without mutants.',
        kind: 'dry-again',
      },
      note: 'Checking 3 tests without mutants.',
    },
  ])(
    'keeps the message of the last $event.kind as the note',
    ({ event, note }) => {
      let progress: LiveProgress = { ...createProgress(), note: 'Older note.' }
      applyRunEvent(progress, event, 600)

      expect(progress).toStrictEqual({ ...createProgress(), note })
    },
  )

  it.each<RunEvent>([
    { files: ['test/cart.test.ts'], kind: 'dry-failed' },
    { file: 'test/cart.test.ts', text: 'secret\n', kind: 'output' },
  ])('leaves the progress as it is on $kind', event => {
    let progress = createProgress()
    applyRunEvent(progress, event, 600)

    expect(progress).toStrictEqual(createProgress())
  })
})
