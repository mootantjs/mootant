import { afterEach, describe, expect, it, vi } from 'vitest'
import { rm } from 'node:fs/promises'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { BunOutcome } from '../../../adapters/bun/types/bun-outcome'
import type { IsolatedUnit } from '../../../types/adapter/isolated-plan'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'
import type { BunRecord } from '../../../adapters/bun/types/bun-record'
import type { UnitEnd } from '../../../types/adapter/unit-end'

import { createSpareProcesses } from '../../../adapters/shared/create-spare-processes'
import { startBunProcess } from '../../../adapters/bun/start-bun-process'
import { createBunDryFile } from '../../helpers/create-bun-dry-file'
import { createBunOutcome } from '../../helpers/create-bun-outcome'
import { createBunHandle } from '../../helpers/create-bun-handle'
import { runIsolated } from '../../../adapters/bun/run-isolated'
import { runBunFile } from '../../../adapters/bun/run-bun-file'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunEnd } from '../../helpers/create-bun-end'
import { createBunTry } from '../../helpers/create-bun-try'

vi.mock(import('../../../adapters/bun/run-bun-file'), () => ({
  runBunFile: vi.fn<typeof runBunFile>(),
}))

vi.mock(import('../../../adapters/bun/start-bun-process'), () => ({
  startBunProcess: vi.fn<typeof startBunProcess>(),
}))

vi.mock(
  import('../../../adapters/shared/create-spare-processes'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createSpareProcesses: vi.fn(actual.createSpareProcesses) }
  },
)

/**
 * Ids of the mutants of the session: the first is reached outside tests by `b`,
 * the last is in `/p/src/b.ts`.
 */
const [STATIC, FIRST, SECOND, OTHER] = [
  'aaaaaaaaaaaa',
  'bbbbbbbbbbbb',
  'cccccccccccc',
  'dddddddddddd',
] as const

/**
 * Records of a unit of `/p/a.test.ts` that reached its mutant and passed its
 * one test.
 */
const PASSED: BunRecord[] = [
  { kind: 'start', time: 100, early: [] },
  { file: '/p/a.test.ts', kind: 'load' },
  { file: '/p/b.test.ts', kind: 'load' },
  { kind: 'reached', exitCode: null, hits: 1 },
  createBunTry({ reached: true, covers: null, name: 'a' }),
  createBunEnd({ ended: 300 }),
]

/**
 * Work directory of the current test.
 */
let directory = ''

/**
 * Creates a session handle with two test files and two switched files, whose
 * dry run saw `b` reach a mutant outside tests.
 *
 * @returns Handle whose test processes run in a fresh work directory.
 */
async function createHandle(): Promise<BunHandle> {
  let handle = await createBunHandle({
    switched: [
      {
        switched: `"${STATIC}" "${FIRST}" "${SECOND}"`,
        file: '/p/src/a.ts',
        original: 'a',
      },
      { switched: `"${OTHER}"`, file: '/p/src/b.ts', original: 'b' },
    ],
    files: ['/p/a.test.ts', '/p/b.test.ts'],
  })
  handle.state.dry = new Map([
    [
      '/p/b.test.ts',
      createBunDryFile('/p/b.test.ts', { entry: { covers: [STATIC] } }),
    ],
    ['/p/a.test.ts', createBunDryFile('/p/a.test.ts', { nodeTest: true })],
  ])
  handle.state.plan = '/switched/plan.json'
  directory = handle.context.workDirectory
  return handle
}

/**
 * Makes the units of a plan, each with a hit limit of 10 and a timeout of 500
 * ms.
 *
 * @param entries - Mutant and test file of each unit.
 * @returns Units of the plan, in the order given.
 */
function createUnits(entries: [string, string][]): IsolatedUnit[] {
  return entries.map(([mutant, file]) => ({
    limits: { hitLimit: 10, timeout: 500 },
    project: '',
    mutant,
    file,
  }))
}

/**
 * Creates the outcome of a process that ran the one test `a` of its file.
 *
 * @param fields - What differs from a clean exit after a passed test.
 * @returns What the process left behind.
 */
function createOutcome(fields: Partial<BunOutcome> = {}): BunOutcome {
  return createBunOutcome(PASSED, {
    cases: [createBunCase('a')],
    spawned: 40,
    ...fields,
  })
}

/**
 * Lists the units that the test processes got, in the order they started.
 *
 * @returns Input of each process, without its deadline.
 */
function listRuns(): Omit<Parameters<typeof runBunFile>[1], 'deadline'>[] {
  return vi
    .mocked(runBunFile)
    .mock.calls.map(([, { deadline: _, ...input }]) => input)
}

describe('runIsolated', () => {
  afterEach(async () => {
    vi.mocked(createSpareProcesses).mockReset()
    vi.mocked(startBunProcess).mockReset()
    vi.mocked(runBunFile).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('runs every unit with its mutant, the file of the mutant, its hit limit and a bail, and reports the facts of the units that have them', async () => {
    let handle = await createHandle()
    let onUnitEnd = vi.fn<(end?: UnitEnd) => void>()
    let final: IsolatedFacts[] = []
    handle.context.onUnitEnd = onUnitEnd
    vi.mocked(runBunFile).mockImplementation((_, { mutant }) =>
      Promise.resolve(
        mutant === FIRST ?
          createBunOutcome(PASSED.slice(0, 2), { cases: null })
        : createOutcome(),
      ),
    )

    let result = await runIsolated(
      handle,
      {
        units: createUnits([
          [SECOND, '/p/a.test.ts'],
          [FIRST, '/p/b.test.ts'],
          [OTHER, '/p/a.test.ts'],
        ]),
      },
      facts => {
        final.push(structuredClone(facts))
      },
    )

    expect(
      result.units.map(facts => [facts.unit, facts.startup, facts.duration]),
    ).toStrictEqual([
      [0, 60, 200],
      [2, 60, 200],
    ])
    expect(result.units[0]!.tests).toMatchObject([
      { mutant: SECOND, failed: false, reached: true },
    ])
    expect(
      final.toSorted((left, right) => left.unit - right.unit),
    ).toStrictEqual(result.units)
    expect(
      onUnitEnd.mock.calls
        .map(([end]) => end!)
        .toSorted((left, right) => left.unit - right.unit),
    ).toStrictEqual([
      { facts: result.units[0], unit: 0 },
      { unit: 1 },
      { facts: result.units[1], unit: 2 },
    ])

    let shared = {
      plan: '/switched/plan.json',
      mode: 'isolated',
      recorder: null,
      hitLimit: 10,
      bail: true,
    }

    expect(listRuns()).toStrictEqual([
      {
        ...shared,
        file: '/p/a.test.ts',
        only: '/p/src/a.ts',
        mutant: SECOND,
        nodeTest: true,
      },
      {
        ...shared,
        file: '/p/b.test.ts',
        only: '/p/src/a.ts',
        nodeTest: false,
        mutant: FIRST,
      },
      {
        ...shared,
        file: '/p/a.test.ts',
        only: '/p/src/b.ts',
        nodeTest: true,
        mutant: OTHER,
      },
    ])
  })

  it('tells with the facts what a unit depended on, unless its code read what cannot be told', async () => {
    let handle = await createHandle()
    vi.mocked(runBunFile).mockImplementation((_, { mutant }) => {
      let records = [
        ...PASSED.slice(0, -1),
        createBunEnd({
          files: ['/p/data.json'],
          environment: ['MODE'],
          modified: ['/p/out'],
          ended: 300,
        }),
      ]
      return Promise.resolve(
        createOutcome({
          records:
            mutant === FIRST ? records : [...records, { kind: 'unknown' }],
        }),
      )
    })
    let { units } = await runIsolated(handle, {
      units: createUnits([
        [FIRST, '/p/a.test.ts'],
        [SECOND, '/p/a.test.ts'],
      ]),
    })
    let [{ inputs }, unknown] = units as [IsolatedFacts, IsolatedFacts]

    expect(Object.keys(inputs!)).toStrictEqual(['dependencies', 'environment'])
    expect(inputs!.environment).toStrictEqual(['MODE'])
    expect(inputs!.dependencies).toStrictEqual(
      expect.arrayContaining(['/p/a.test.ts', '/p/b.test.ts', '/p/data.json']),
    )
    expect(unknown).toMatchObject({ reached: true, unit: 1 })
    expect(unknown).not.toHaveProperty('inputs')
  })

  it('stops a unit past its timeout', async () => {
    let handle = await createHandle()
    vi.mocked(runBunFile).mockResolvedValue(createOutcome())

    await runIsolated(handle, { units: createUnits([[FIRST, '/p/a.test.ts']]) })

    let [{ deadline }] = vi
      .mocked(runBunFile)
      .mock.calls.map(([, input]) => input) as [
      Parameters<typeof runBunFile>[1],
    ]
    let watch = { spawned: 5, last: 5 }

    expect(deadline({ ...watch, records: [] })).toBe(10_505)
    expect(deadline({ ...watch, records: [PASSED[0]!] })).toBe(600)
  })

  it('reads the exit code by the dry run of the test file, and takes a mutant as static that any test file reached outside tests', async () => {
    let handle = await createHandle()
    let units = createUnits([
      [FIRST, '/p/a.test.ts'],
      [FIRST, '/p/b.test.ts'],
    ])
    vi.mocked(runBunFile).mockResolvedValue(createOutcome({ code: 3 }))
    let entry = { covers: [STATIC] }
    handle.state.dry
      .set('/p/a.test.ts', createBunDryFile('/p/a.test.ts'))
      .set('/p/b.test.ts', createBunDryFile('/p/b.test.ts', { code: 3, entry }))

    let { units: ended } = await runIsolated(handle, { units })

    expect(ended.map(facts => facts.hookError)).toStrictEqual([
      'The test process ended with exit code 3 though no test failed.',
      null,
    ])

    handle.state.dry.set(
      '/p/b.test.ts',
      createBunDryFile('/p/b.test.ts', { code: null, entry }),
    )
    let { units: again } = await runIsolated(handle, { units })

    expect(again.map(facts => facts.hookError)).toStrictEqual([
      'The test process ended with exit code 3 though no test failed.',
      null,
    ])

    vi.mocked(runBunFile).mockResolvedValue(
      createBunOutcome(
        [
          ...PASSED.slice(0, 2),
          createBunTry({
            message: 'no',
            failed: true,
            covers: null,
            name: 'a',
          }),
          { kind: 'reached', exitCode: null, hits: 1 },
          createBunEnd(),
        ],
        {
          errors: { outside: null, reason: null, count: 1, early: 1 },
          cases: [createBunCase('a', { outcome: 'failed' })],
          code: 1,
        },
      ),
    )
    let { units: failed } = await runIsolated(handle, {
      units: createUnits([
        [STATIC, '/p/a.test.ts'],
        [FIRST, '/p/a.test.ts'],
      ]),
    })

    expect(failed.map(facts => facts.unit)).toStrictEqual([1])
  })

  it('runs a unit again without a bail, in a process of its own, once the bail fired for a test that did not fail in the end', async () => {
    let handle = await createHandle()
    let spare = { pid: 5 } as never
    vi.mocked(createSpareProcesses).mockReturnValue({
      take: () => spare,
      stop: () => {},
    })
    vi.mocked(runBunFile).mockImplementation((_, { bail }) =>
      Promise.resolve(
        bail ?
          createOutcome({
            records: [...PASSED.slice(0, -1), { kind: 'bail', seq: 0 }],
          })
        : createOutcome(),
      ),
    )

    let result = await runIsolated(handle, {
      units: createUnits([[FIRST, '/p/a.test.ts']]),
    })

    expect(listRuns().map(input => [input.bail, input.spare])).toStrictEqual([
      [true, spare],
      [false, undefined],
    ])
    expect(result.units).toMatchObject([{ reached: true, startup: 60 }])
    expect(result.units[0]!.inputs).toBeDefined()
    expect(handle.state.odd).toBeNull()
  })

  it('runs every test of a unit whose test file runs whole, once', async () => {
    let handle = await createHandle()
    handle.state.dry.set(
      '/p/a.test.ts',
      createBunDryFile('/p/a.test.ts', { whole: true }),
    )
    vi.mocked(runBunFile).mockResolvedValue(createOutcome())

    await runIsolated(handle, { units: createUnits([[FIRST, '/p/a.test.ts']]) })

    expect(listRuns().map(({ bail }) => bail)).toStrictEqual([false])
  })

  it('counts the units whose report and records contradict each other', async () => {
    let handle = await createHandle()
    handle.workers = 1
    vi.mocked(runBunFile).mockImplementation((_, { mutant }) =>
      Promise.resolve(
        mutant === FIRST ? createOutcome() : (
          createOutcome({ cases: [createBunCase(mutant!)] })
        ),
      ),
    )

    let result = await runIsolated(handle, {
      units: createUnits([
        [FIRST, '/p/a.test.ts'],
        [SECOND, '/p/b.test.ts'],
        [OTHER, '/p/a.test.ts'],
      ]),
    })

    expect(result.units.map(facts => facts.unit)).toStrictEqual([0])
    expect(handle.state.odd).toStrictEqual({
      first: `b.test.ts: no record of the test "${SECOND}", which the report has`,
      count: 2,
    })
  })

  it('runs units of one test file at once only with parallel units', async () => {
    let handle = await createHandle()
    let running = 0
    let most = 0
    vi.mocked(runBunFile).mockImplementation(async () => {
      running += 1
      most = Math.max(most, running)
      await new Promise(resolve => {
        setTimeout(resolve, 20)
      })
      running -= 1
      return createOutcome()
    })
    let units = createUnits([
      [FIRST, '/p/a.test.ts'],
      [SECOND, '/p/a.test.ts'],
    ])

    await runIsolated(handle, { units })

    expect(most).toBe(1)

    handle.context.parallelUnits = true
    let result = await runIsolated(handle, { units })

    expect(most).toBe(2)
    expect(result.units.map(facts => facts.unit)).toStrictEqual([0, 1])
  })

  it('runs units in spares, starts a process of its own for the next unit and the next of the file after one that lingered and where a spare ended before the unit, and stops the spares left, also after an error', async () => {
    let handle = await createHandle()
    handle.workers = 1
    let spare = { pid: 5 } as never
    let spares = {
      take: vi.fn((index: number, fresh: boolean) =>
        !fresh && index > 2 ? spare : null,
      ),
      stop: vi.fn(),
    }
    vi.mocked(createSpareProcesses).mockReturnValue(spares)
    vi.mocked(startBunProcess).mockReturnValue(spare)
    vi.mocked(runBunFile).mockImplementation((_, input) => {
      if (input.mutant === STATIC) {
        return Promise.reject(new Error('broken'))
      }
      if (input.spare !== undefined && input.mutant === SECOND) {
        return Promise.resolve(createBunOutcome([], { cases: null }))
      }
      return Promise.resolve(
        createOutcome({ lingering: input.mutant === OTHER }),
      )
    })
    let units = createUnits([
      [OTHER, '/p/a.test.ts'],
      [FIRST, '/p/b.test.ts'],
      [FIRST, '/p/a.test.ts'],
      [SECOND, '/p/a.test.ts'],
      [FIRST, '/p/b.test.ts'],
    ])

    let result = await runIsolated(handle, { units })

    expect(vi.mocked(createSpareProcesses)).toHaveBeenCalledExactlyOnceWith(
      handle,
      units.map(({ file }) => ({ key: file, file })),
      expect.any(Function),
    )
    expect(spares.take.mock.calls).toStrictEqual([
      [0, false],
      [1, true],
      [2, true],
      [3, false],
      [4, false],
    ])
    expect(listRuns().map(input => [input.mutant, input.spare])).toStrictEqual([
      [OTHER, undefined],
      [FIRST, undefined],
      [FIRST, undefined],
      [SECOND, spare],
      [SECOND, undefined],
      [FIRST, spare],
    ])
    expect(
      result.units.map(facts => [facts.unit, facts.startup]),
    ).toStrictEqual([
      [0, 60],
      [1, 60],
      [2, 60],
      [3, 60],
      [4, 0],
    ])
    expect(spares.stop).toHaveBeenCalledExactlyOnceWith()

    handle.context.parallelUnits = true

    await expect(
      runIsolated(handle, { units: createUnits([[STATIC, '/p/a.test.ts']]) }),
    ).rejects.toThrow('broken')
    expect(vi.mocked(createSpareProcesses)).toHaveBeenLastCalledWith(
      handle,
      [{ file: '/p/a.test.ts', key: '0' }],
      expect.any(Function),
    )

    let [, , start] = vi.mocked(createSpareProcesses).mock.calls[0]!

    expect(start!('/p/a.test.ts')).toBe(spare)
    expect(startBunProcess).toHaveBeenCalledExactlyOnceWith(
      handle,
      '/p/a.test.ts',
    )
    expect(spares.stop).toHaveBeenCalledTimes(2)
  })
})
