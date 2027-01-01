import { describe, expect, it, vi } from 'vitest'

import type {
  VitestHeartbeat,
  VitestOutRecord,
} from '../../../adapters/vitest/types/vitest-worker'
import type { VitestHandle } from '../../../adapters/vitest/types/vitest-session-state'
import type { BatchResult } from '../../../types/adapter/batch-result'

import { readUnitInputs } from '../../../adapters/vitest/read-unit-inputs'
import { createUnitOutcome } from '../../helpers/create-unit-outcome'
import { createTryFacts } from '../../helpers/create-try-facts'
import { runBatch } from '../../../adapters/vitest/run-batch'
import { runPlan } from '../../../adapters/vitest/run-plan'

vi.mock(import('../../../adapters/vitest/run-plan'), () => ({
  runPlan: vi.fn(),
}))

vi.mock(import('../../../adapters/vitest/read-unit-inputs'), () => ({
  readUnitInputs: vi.fn(
    (
      _handle: unknown,
      _unit: unknown,
      reported?: { dependencies: string[] | null; environment: string[] },
    ) =>
      Promise.resolve(
        reported === undefined || reported.dependencies === null ?
          null
        : {
            dependencies: reported.dependencies,
            environment: reported.environment,
          },
      ),
  ),
}))

let end = {
  dependencies: ['/p/a.test.ts'],
  environment: ['MODE'],
  kind: 'end' as const,
  concurrent: false,
  abandoned: false,
  filtered: false,
  loadDuration: 1,
  hookError: null,
  loadError: null,
  reached: false,
  writes: false,
  modified: [],
  duration: 2,
  covers: [],
  strays: [],
  booted: 0,
  hits: 0,
  unit: 0,
}

/**
 * Builds the beat of a hung worker.
 *
 * @param mutant - Active mutant, or null.
 * @param test - Running test, or null.
 * @returns Heartbeat.
 */
function createBeat(
  mutant: string | null,
  test: string | null,
): VitestHeartbeat {
  return {
    file: '/a.ts',
    sequence: 2,
    budget: 900,
    name: test,
    unit: 0,
    pid: 1,
    mutant,
    test,
  }
}

describe('runBatch', () => {
  it('turns unit records into tries, late errors, hook errors and incomplete units', async () => {
    let tries = [
      createTryFacts({ test: 't' }),
      createTryFacts({ mutant: 'm', test: 't' }),
    ]
    vi.mocked(runPlan).mockResolvedValue({
      units: [
        createUnitOutcome([
          { kind: 'test', name: 't', line: 1, tries },
          { message: 'late', kind: 'late', mutant: 'm', test: 't' },
          end,
        ]),
        createUnitOutcome([], { hung: createBeat('m', 't') }),
        createUnitOutcome([], { hung: createBeat(null, null) }),
        createUnitOutcome([], { hung: createBeat('m', null) }),
        createUnitOutcome([], { claimed: false, pid: null }),
        createUnitOutcome([{ ...end, abandoned: true }]),
        createUnitOutcome([end], { hung: createBeat('m', 't') }),
        createUnitOutcome([{ ...end, hookError: 'afterAll boom' }]),
        createUnitOutcome([{ ...end, dependencies: null }]),
      ],
      error: null,
    })
    let plan = { concurrency: 2, units: [] } as never
    let result = await runBatch({} as VitestHandle, plan)

    expect(runPlan).toHaveBeenCalledWith(
      {},
      {
        describe: expect.any(Function) as () => never,
        concurrency: 2,
        mode: 'batch',
        units: [],
      },
    )
    expect(result.tries).toStrictEqual([
      { ...tries[0], unit: 0 },
      { ...tries[1], unit: 0 },
      {
        message:
          'This try ran past its time budget, and its worker was stopped.',
        timedOut: true,
        skipped: false,
        reached: true,
        failed: false,
        duration: 900,
        covers: null,
        mutant: 'm',
        strays: [],
        test: 't',
        hits: 0,
        unit: 1,
      },
    ])
    expect(result.inputs).toStrictEqual(
      [0, 5, 6, 7].map(unit => ({
        dependencies: ['/p/a.test.ts'],
        environment: ['MODE'],
        unit,
      })),
    )
    expect(result.late).toStrictEqual([
      { message: 'late', mutant: 'm', test: 't' },
    ])
    expect(result.hookErrors).toStrictEqual([
      { message: 'afterAll boom', unit: 7 },
    ])
    expect(
      result.incomplete.map(entry => [entry.unit, entry.reason]),
    ).toStrictEqual([
      [1, 'hang'],
      [2, 'hang'],
      [3, 'hang'],
      [4, 'crash'],
      [5, 'abandoned'],
    ])
    expect(result.incomplete[3]!.message).toBe(
      'The worker stopped without reporting.',
    )
  })

  it('hands on the facts of a unit as it ends, as the result has them, and reads once what it read', async () => {
    let tries = [
      createTryFacts({ test: 't' }),
      createTryFacts({ failed: true, mutant: 'm', test: 't' }),
      createTryFacts({ test: 't' }),
    ]
    let records: VitestOutRecord[] = [
      { kind: 'test', name: 't', line: 1, tries },
      { message: 'late', kind: 'late', mutant: 'm', test: 't' },
      { ...end, hookError: 'afterAll boom' },
    ]
    let handed: BatchResult[] = []
    let described: unknown[] = []
    vi.mocked(runPlan).mockImplementation(async (_handle, plan) => {
      let ended = { hung: null, records, pid: 1 }
      described.push(
        plan.describe(1, ended),
        plan.describe(0, { ...ended, records: [] }),
      )
      await plan.settle!(plan.describe(1, ended), records)
      return {
        units: [createUnitOutcome([]), createUnitOutcome(records)],
        error: null,
      }
    })
    vi.mocked(readUnitInputs).mockClear()
    let result = await runBatch({} as VitestHandle, { units: [] }, facts => {
      handed.push(facts)
    })

    expect(described).toStrictEqual([{ duration: 2, unit: 1 }, { unit: 0 }])
    expect(handed).toStrictEqual([
      {
        ...result,
        incomplete: result.incomplete.filter(({ unit }) => unit === 1),
      },
    ])
    expect(handed[0]).toStrictEqual({
      inputs: [
        { dependencies: ['/p/a.test.ts'], environment: ['MODE'], unit: 1 },
      ],
      hookErrors: [{ message: 'afterAll boom', unit: 1 }],
      late: [{ message: 'late', mutant: 'm', test: 't' }],
      tries: tries.map(facts => ({ ...facts, unit: 1 })),
      incomplete: [],
    })
    expect(
      vi.mocked(readUnitInputs).mock.calls.filter(([, , given]) => given),
    ).toHaveLength(1)
  })

  it('names the run error of a crashed unit', async () => {
    vi.mocked(runPlan).mockResolvedValue({
      error: 'Worker forks emitted error.',
      units: [createUnitOutcome([])],
    })

    expect(
      (await runBatch({} as VitestHandle, { units: [] })).incomplete,
    ).toStrictEqual([
      { message: 'Worker forks emitted error.', reason: 'crash', unit: 0 },
    ])
  })
})
