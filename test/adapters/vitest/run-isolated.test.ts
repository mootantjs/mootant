import { setImmediate } from 'node:timers/promises'
import { describe, expect, it, vi } from 'vitest'

import type { VitestHeartbeat } from '../../../adapters/vitest/types/vitest-worker'

import { readUnitInputs } from '../../../adapters/vitest/read-unit-inputs'
import { createUnitOutcome } from '../../helpers/create-unit-outcome'
import { runIsolated } from '../../../adapters/vitest/run-isolated'
import { createTryFacts } from '../../helpers/create-try-facts'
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
        reported!.dependencies === null ?
          null
        : {
            dependencies: reported!.dependencies,
            environment: reported!.environment,
          },
      ),
  ),
}))

/**
 * End record of a unit that told nothing.
 */
const END = {
  kind: 'end' as const,
  concurrent: false,
  abandoned: false,
  dependencies: [],
  filtered: false,
  hookError: null,
  loadError: null,
  loadDuration: 1,
  environment: [],
  reached: false,
  writes: false,
  modified: [],
  duration: 1,
  strays: [],
  covers: [],
  booted: 0,
  hits: 0,
  unit: 0,
}

describe('runIsolated', () => {
  it('turns unit records into unit facts', async () => {
    let tries = [
      createTryFacts({ reached: true, duration: 2, test: 'a', hits: 3 }),
      createTryFacts({ duration: 4, test: 'b', hits: 1 }),
    ]
    let records = [
      { kind: 'test' as const, tries: [tries[0]!], name: 'a', line: 1 },
      { kind: 'test' as const, tries: [tries[1]!], name: 'b', line: 2 },
    ]
    vi.mocked(runPlan).mockResolvedValue({
      units: [
        createUnitOutcome(
          [
            ...records,
            {
              ...END,
              dependencies: ['/p/a.test.ts'],
              hookError: 'afterAll boom',
              environment: ['MODE'],
              loadError: 'boom',
              strays: ['stray'],
              reached: true,
              booted: 1150,
              duration: 9,
              hits: 7,
            },
          ],
          { pid: 100 },
        ),
        createUnitOutcome([], { claimed: false, pid: null }),
        createUnitOutcome(records, { hung: {} as VitestHeartbeat }),
        createUnitOutcome([]),
        createUnitOutcome([
          {
            ...END,
            hookError: 'Hook timed out in 519ms.',
            reached: true,
            duration: 600,
            booted: 2500,
            hits: 1,
            unit: 4,
          },
        ]),
      ],
      error: null,
    })

    let plan = { units: [] }
    let handle = { state: { spawns: new Map([[100, 1000]]) } } as never

    await expect(runIsolated(handle, plan)).resolves.toStrictEqual({
      units: [
        {
          inputs: { dependencies: ['/p/a.test.ts'], environment: ['MODE'] },
          hookError: 'afterAll boom',
          loadError: 'boom',
          strays: ['stray'],
          incomplete: null,
          timedOut: false,
          reached: true,
          tests: tries,
          startup: 150,
          duration: 9,
          hits: 7,
          unit: 0,
        },
        {
          incomplete: 'hang',
          tests: [tries[0]],
          timedOut: false,
          hookError: null,
          loadError: null,
          reached: true,
          duration: 6,
          strays: [],
          hits: 4,
          unit: 2,
        },
        {
          incomplete: 'crash',
          timedOut: false,
          hookError: null,
          loadError: null,
          reached: false,
          duration: 0,
          strays: [],
          tests: [],
          hits: 0,
          unit: 3,
        },
        {
          inputs: { dependencies: [], environment: [] },
          hookError: 'Hook timed out in 519ms.',
          incomplete: null,
          loadError: null,
          timedOut: true,
          reached: true,
          duration: 600,
          startup: 0,
          strays: [],
          tests: [],
          hits: 1,
          unit: 4,
        },
      ],
    })
    expect(readUnitInputs).toHaveBeenCalledTimes(2)

    let [[, { describe: describeUnit }]] = vi.mocked(runPlan).mock.calls as [
      Parameters<typeof runPlan>,
    ]

    expect(describeUnit!(2, { hung: null, pid: 102, records })).toStrictEqual({
      incomplete: 'crash',
      tests: [tries[0]],
      timedOut: false,
      hookError: null,
      loadError: null,
      reached: true,
      duration: 6,
      strays: [],
      hits: 4,
      unit: 2,
    })
  })

  it('reads the records of a few units at a time', async () => {
    let read = 0
    let ended = 0
    let most = 0
    vi.mocked(readUnitInputs).mockImplementation(async () => {
      await setImmediate()
      ended += 1
      return null
    })
    vi.mocked(runPlan).mockResolvedValue({
      units: Array.from({ length: 100 }, () =>
        createUnitOutcome([], {
          readRecords: () => {
            read += 1
            most = Math.max(most, read - ended)
            return [END]
          },
        }),
      ),
      error: null,
    })

    let handle = { state: { spawns: new Map() } } as never
    let { units } = await runIsolated(handle, { units: [] })

    expect(units.map(facts => facts.unit)).toStrictEqual(
      Array.from({ length: 100 }, (_, unit) => unit),
    )
    expect([read, ended]).toStrictEqual([100, 100])
    expect(most).toBeLessThanOrEqual(16)
  })
})
