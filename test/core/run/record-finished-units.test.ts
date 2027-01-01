import type { Mock } from 'vitest'

import { describe, expect, it, vi } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { BatchResult } from '../../../types/adapter/batch-result'
import type { IsolatedRequest } from '../../../types/run/run-state'
import type { RunCache } from '../../../types/cache/run-cache'

import { recordFinishedUnits } from '../../../core/run/record-finished-units'
import { createFakeCache } from '../../helpers/create-fake-cache'
import { planIsolated } from '../../../core/run/plan-isolated'
import { createTestRun } from '../../helpers/create-test-run'
import { planBatch } from '../../../core/run/plan-batch'

/**
 * Starts an isolated run in which `k` is killed again after an earlier kill,
 * `f` is killed for the first time and `s` survives.
 *
 * @returns State of the run, the calls that record units and the facts of its
 *   units in plan order.
 */
async function startUnits(): Promise<{
  state: Awaited<ReturnType<typeof createTestRun>>['state']
  recordUnit: Mock<RunCache['recordUnit']>
  units: IsolatedFacts[]
}> {
  let { session, state } = await createTestRun(
    {
      tests: [
        {
          kills: { k: 'boom', f: 'boom' },
          covers: ['k', 'f', 's'],
          file: '/t/a.test.ts',
          id: 'a',
        },
      ],
      cacheInputs: { settings: null, files: [] },
    },
    { mutants: ['k', 'f', 's'], isolate: true },
  )
  let recordUnit = vi.fn<RunCache['recordUnit']>()
  state.cache = createFakeCache({ recordUnit })
  let requests = ['k', 'f', 's'].map((mutant): IsolatedRequest => ({
    ...(mutant === 'k' && {
      kills: [
        {
          file: '/t/a.test.ts',
          cause: 'assertion',
          status: 'Killed',
          message: 'boom',
          test: 'a',
        },
      ],
    }),
    file: '/t/a.test.ts',
    confirming: false,
    crashed: false,
    retried: false,
    raised: false,
    mutant,
  }))
  let plan = planIsolated(state, requests)
  let { units } = await session.runIsolated(plan)
  state.running = { finished: [], requests, plan }
  return { recordUnit, units, state }
}

describe('recordFinishedUnits', () => {
  it('records the confirmed kill and the pass of units that ended, and no kill that waits for its confirmation', async () => {
    let { recordUnit, state, units } = await startUnits()
    state.running!.finished.push(...units.toReversed())
    recordFinishedUnits(state)

    expect(
      recordUnit.mock.calls.map(([mutant, file, evidence]) => [
        mutant.mutant.id,
        file,
        evidence.verdict === 'survived' ?
          evidence.verdict
        : evidence.verdict.status,
        evidence.inputs,
      ]),
    ).toStrictEqual([
      [
        's',
        '/t/a.test.ts',
        'survived',
        { dependencies: ['/t/a.test.ts'], environment: [] },
      ],
      [
        'k',
        '/t/a.test.ts',
        'Killed',
        { dependencies: ['/t/a.test.ts'], environment: [] },
      ],
    ])
  })

  it('records of a batch run only what the units that ended proved by their own control tries and inputs', async () => {
    let files = ['/t/a.test.ts', '/t/b.test.ts', '/t/c.test.ts']
    let mutants = ['k', 's', 'h', 'x', 'u', 'r']
    let { session, state } = await createTestRun(
      {
        tests: [
          {
            kills: { k: 'boom', x: 'boom' },
            covers: ['k', 's', 'h', 'x'],
            file: files[0]!,
            hangs: ['h'],
            id: 'a',
          },
          { kills: { u: 'boom' }, file: files[1]!, covers: ['u'], id: 'b' },
          { kills: { r: 'boom' }, file: files[2]!, covers: ['r'], id: 'c' },
        ],
        cacheInputs: { settings: null, files: [] },
      },
      { mutants },
    )
    let recordBatch = vi.fn<RunCache['recordBatch']>()
    state.cache = createFakeCache({ recordBatch })
    let plan = planBatch(
      state,
      [
        ...['k', 's', 'h', 'x'].map(mutant => ({ test: 'a', mutant })),
        { mutant: 'u', test: 'b' },
        { mutant: 'r', test: 'c' },
      ],
      1,
    )
    let finished: BatchResult[] = []
    await session.runBatch(plan, facts => {
      finished.push(facts)
    })
    let [first, second] = finished
    /**
     * The control try after `x` fails, and a late error follows `s`.
     */
    first!.tries[
      first!.tries.findIndex(({ mutant }) => mutant === 'x') + 1
    ]!.failed = true
    first!.late.push({ message: 'late', mutant: 's', test: 'a' })
    state.runningBatch = {
      finished: [second!, first!],
      confirming: false,
      plan,
    }
    recordFinishedUnits(state)

    let inputs = { dependencies: [files[0]], environment: [], unit: 0 }

    expect(
      recordBatch.mock.calls.map(([mutant, test, evidence]) => [
        mutant.mutant.id,
        test,
        evidence,
      ]),
    ).toStrictEqual([
      [
        'k',
        'a',
        {
          verdict: {
            cause: 'assertion',
            status: 'Killed',
            message: 'boom',
            file: files[0],
            test: 'a',
          },
          inputs,
        },
      ],
      ['s', 'a', { verdict: 'survived', inputs }],
      [
        'u',
        'b',
        {
          verdict: {
            cause: 'assertion',
            status: 'Killed',
            message: 'boom',
            file: files[1],
            test: 'b',
          },
          inputs: { dependencies: [files[1]], environment: [], unit: 1 },
        },
      ],
    ])
  })

  it('records nothing of units that did not end and nothing between isolated runs', async () => {
    let { recordUnit, state } = await startUnits()
    recordFinishedUnits(state)
    state.running = null
    recordFinishedUnits(state)

    expect(recordUnit).not.toHaveBeenCalled()
  })

  it('records nothing when the adapter reported a unit twice', async () => {
    let { recordUnit, state, units } = await startUnits()
    state.running!.finished.push(...units, units[0]!)

    expect(() => {
      recordFinishedUnits(state)
    }).toThrow('reported unit 0 more than once')
    expect(recordUnit).not.toHaveBeenCalled()
  })
})
