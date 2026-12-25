import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'

import type { DryRunRequest } from '../../../types/adapter/dry-run-request'
import type { BunOutcome } from '../../../adapters/bun/types/bun-outcome'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'
import type { BunRecord } from '../../../adapters/bun/types/bun-record'

import { findWholeRunFiles } from '../../../adapters/bun/find-whole-run-files'
import { collectBunInputs } from '../../../adapters/bun/collect-bun-inputs'
import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { createBunOutcome } from '../../helpers/create-bun-outcome'
import { getChildPath } from '../../../adapters/bun/get-child-path'
import { createBunHandle } from '../../helpers/create-bun-handle'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { runBunFile } from '../../../adapters/bun/run-bun-file'
import { createBunCase } from '../../helpers/create-bun-case'
import { createBunOpen } from '../../helpers/create-bun-open'
import { createBunEnd } from '../../helpers/create-bun-end'
import { createBunTry } from '../../helpers/create-bun-try'
import { runDry } from '../../../adapters/bun/run-dry'

vi.mock(import('../../../adapters/bun/run-bun-file'), () => ({
  runBunFile: vi.fn(),
}))

vi.mock(import('../../../adapters/bun/find-whole-run-files'), () => ({
  findWholeRunFiles: vi.fn<typeof findWholeRunFiles>(),
}))

vi.mock(import('../../../adapters/bun/collect-bun-inputs'), () => ({
  collectBunInputs: vi.fn<typeof collectBunInputs>(() => null),
}))

/**
 * Session of the current test, which switches `/p/src/a.ts` with one mutant.
 */
let handle: BunHandle

/**
 * Creates the outcome of a process that ran the one test `t` of a file.
 *
 * @param file - Absolute path of the test file.
 * @param input - What the process did besides.
 * @param input.records - What it recorded between its start and the test.
 * @param input.end - What differs from an end record without anything.
 * @returns What the process left behind.
 */
function createOutcome(
  file: string,
  input: {
    end?: Parameters<typeof createBunEnd>[0]
    records?: BunRecord[]
  } = {},
): BunOutcome {
  return createBunOutcome(
    [
      { kind: 'start', early: [], time: 0 },
      { kind: 'load', file },
      ...(input.records ?? []),
      createBunOpen({ name: 't' }),
      createBunTry({ name: 't' }),
      createBunEnd(input.end),
    ],
    { cases: [createBunCase('t')] },
  )
}

/**
 * Makes test processes leave the given outcomes by test file, else that of a
 * file with one test that loads no source.
 *
 * @param byFile - Outcomes by the absolute path of the test file.
 */
function mockRuns(byFile: Record<string, BunOutcome> = {}): void {
  vi.mocked(runBunFile).mockImplementation((_, { file }) =>
    Promise.resolve(byFile[file] ?? createOutcome(file)),
  )
}

/**
 * Lists the test files that ran, in the order they started.
 *
 * @returns Absolute paths.
 */
function listRuns(): string[] {
  return vi.mocked(runBunFile).mock.calls.map(([, input]) => input.file)
}

describe('runDry', () => {
  beforeEach(async () => {
    handle = await createBunHandle({
      switched: [
        { switched: 'x("0a1b2c3d4e5f")', file: '/p/src/a.ts', original: 'o' },
      ],
      files: ['/p/a.test.ts', '/p/b.test.ts', '/p/c.test.ts'],
    })
  })

  afterEach(async () => {
    vi.mocked(findWholeRunFiles).mockReset()
    vi.mocked(collectBunInputs).mockClear()
    vi.mocked(runBunFile).mockReset()
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it('refuses to run each test twice in a row', async () => {
    await expect(
      runDry(handle, createDryRunRequest({ repeat: true })),
    ).rejects.toThrow(
      'The bun adapter runs each test once; it cannot try tests twice in a row.',
    )
  })

  it('runs every test file first, reports those that load a related file, and remembers what they did', async () => {
    let onUnitEnd = vi.fn<() => void>()
    handle.context.onUnitEnd = onUnitEnd
    mockRuns({
      '/p/b.test.ts': {
        ...createOutcome('/p/b.test.ts', {
          records: [
            { file: '/p/src/a.ts', kind: 'load' },
            { file: '/p/src/a.ts', kind: 'served' },
            { file: '/p/lib.ts?raw', kind: 'load' },
          ],
          end: { covers: ['m'] },
        }),
        spawned: 100,
        exited: 140,
        code: 3,
      },
    })

    let result = await runDry(
      handle,
      createDryRunRequest({ related: ['/p/src/a.ts'] }),
    )

    expect(listRuns()).toStrictEqual([
      '/p/a.test.ts',
      '/p/b.test.ts',
      '/p/c.test.ts',
    ])
    expect(result).toMatchObject({
      files: [
        {
          file: '/p/b.test.ts',
          dependencies: null,
          loadFailed: false,
          covers: ['m'],
        },
      ],
      tests: [
        {
          id: getTestId('/p', '/p/b.test.ts', { occurrence: 0, name: 't' }),
          file: '/p/b.test.ts',
        },
      ],
      served: ['/p/src/a.ts'],
      mismatched: [],
      unserved: [],
      outside: [],
      hung: [],
    })
    expect(result.files).toHaveLength(1)
    expect(result.tests).toHaveLength(1)
    expect(onUnitEnd).toHaveBeenCalledTimes(3)

    let { state } = handle

    expect(state.modules.get('/p/b.test.ts')).toStrictEqual(
      new Set(['/p/b.test.ts', '/p/src/a.ts', '/p/lib.ts']),
    )
    expect([...state.dry.keys()]).toStrictEqual([
      '/p/a.test.ts',
      '/p/b.test.ts',
      '/p/c.test.ts',
    ])
    expect(state.dry.get('/p/a.test.ts')).toMatchObject({
      tests: [{ file: '/p/a.test.ts', name: 't' }],
      entry: { file: '/p/a.test.ts', covers: [] },
      past: [],
      code: 0,
    })
    expect(state.dry.get('/p/b.test.ts')).toStrictEqual({
      entry: result.files[0],
      tests: result.tests,
      nodeTest: false,
      whole: false,
      past: [],
      time: 40,
      code: 3,
    })
  })

  it('notes the test files whose units run every test: those that changed files or expect a test to fail', async () => {
    let [expected, broken] = ['/p/b.test.ts', '/p/c.test.ts'].map(file => {
      let outcome = createOutcome(file)
      return {
        ...outcome,
        records: outcome.records.map(record =>
          record.kind === 'try' ? { ...record, failed: true } : record,
        ),
      }
    })
    mockRuns({
      '/p/c.test.ts': {
        ...broken!,
        cases: [createBunCase('t', { outcome: 'failed', message: 'wrong' })],
        code: 1,
      },
      '/p/a.test.ts': createOutcome('/p/a.test.ts', { end: { writes: true } }),
      '/p/b.test.ts': expected!,
    })

    await runDry(handle, createDryRunRequest({}))

    expect(
      [...handle.state.dry].map(([file, { whole }]) => [file, whole]),
    ).toStrictEqual([
      ['/p/a.test.ts', true],
      ['/p/b.test.ts', true],
      ['/p/c.test.ts', false],
    ])
  })

  it('tells what a test file depended on, and only its modules when it failed, by which the core finds what broke it', async () => {
    let records: BunRecord[] = [{ file: '/p/src/a.ts', kind: 'load' }]
    let failed = createOutcome('/p/b.test.ts', { records })
    let broken = createOutcome('/p/c.test.ts', { records })
    failed.cases = [createBunCase('t', { outcome: 'failed', message: 'no' })]
    broken.cases = [
      createBunCase('t'),
      createBunCase('(unnamed)', { outcome: 'failed', message: 'no' }),
    ]
    mockRuns({
      '/p/a.test.ts': createOutcome('/p/a.test.ts', { records }),
      '/p/b.test.ts': failed,
      '/p/c.test.ts': broken,
    })
    let inputs = {
      dependencies: ['/p/a.test.ts', '/p/data.json'],
      environment: ['MODE'],
      modified: ['/p/out'],
    }
    vi.mocked(collectBunInputs).mockReturnValueOnce(inputs)
    let { files } = await runDry(
      handle,
      createDryRunRequest({ related: ['/p/src/a.ts'] }),
    )
    let [own, test, kept] = files

    expect(own).toMatchObject(inputs)
    expect(test!.dependencies).toStrictEqual(['/p/b.test.ts', '/p/src/a.ts'])
    expect(kept!.dependencies).toStrictEqual(['/p/c.test.ts', '/p/src/a.ts'])
    expect(vi.mocked(collectBunInputs)).toHaveBeenCalledExactlyOnceWith(
      handle,
      expect.arrayContaining([{ file: '/p/a.test.ts', kind: 'load' }]),
      '/p/a.test.ts',
    )
  })

  it('notes the switched files that load in processes and workers of the tests, each with the first test file', async () => {
    mockRuns({
      '/p/c.test.ts': createOutcome('/p/c.test.ts', {
        records: [
          { file: '/p/src/b.ts', kind: 'child' },
          { file: '/p/src/a.ts', kind: 'child' },
        ],
      }),
      '/p/b.test.ts': createOutcome('/p/b.test.ts', {
        records: [{ file: '/p/src/a.ts', kind: 'child' }],
      }),
    })
    await runDry(handle, createDryRunRequest({}))
    let children = new Map([
      ['/p/src/a.ts', '/p/b.test.ts'],
      ['/p/src/b.ts', '/p/c.test.ts'],
    ])

    expect(handle.state.children).toStrictEqual(children)

    mockRuns()
    await runDry(handle, createDryRunRequest({}))

    expect(handle.state.children).toStrictEqual(children)
  })

  it('looks for files that pass only in the whole run once it knows its result', async () => {
    mockRuns()
    let request = createDryRunRequest({ instrumented: false })
    let result = await runDry(handle, request)

    expect(vi.mocked(findWholeRunFiles)).toHaveBeenCalledExactlyOnceWith(
      handle,
      request,
      result,
    )

    vi.mocked(findWholeRunFiles).mockRejectedValue(new Error('passes there'))

    await expect(runDry(handle, request)).rejects.toThrow('passes there')
  })

  it('gives each process the switched files, no mutant and the budgets of the request', async () => {
    mockRuns()

    await runDry(
      handle,
      createDryRunRequest({ timeouts: { file: 1000, test: 100 } }),
    )

    let { workDirectory } = handle.context
    let plan = path.join(workDirectory, 'switched', 'plan.json')
    let [own, input] = vi.mocked(runBunFile).mock.calls[0]!

    expect(own).toBe(handle)
    expect(input).toStrictEqual({
      deadline: expect.any(Function) as typeof input.deadline,
      recorder: getChildPath('record-child'),
      file: '/p/a.test.ts',
      nodeTest: true,
      hitLimit: null,
      mutant: null,
      bail: false,
      mode: 'dry',
      only: null,
      plan,
    })
    expect(input.deadline({ records: [], spawned: 0, last: 5 })).toBe(1005)
    expect(handle.state.plan).toBe(plan)
    expect(JSON.parse(await readFile(plan, 'utf8'))).toStrictEqual({
      '/p/src/a.ts': path.join(workDirectory, 'switched', '0.json'),
    })
  })

  it.each<Partial<DryRunRequest>>([
    { files: [{ file: '/p/a.test.ts', project: '' }] },
    { instrumented: false },
  ])(
    'asks nothing of the processes that the tests start in a run with %j',
    async fields => {
      mockRuns()
      await runDry(handle, createDryRunRequest(fields))
      let [, { recorder }] = vi.mocked(runBunFile).mock.calls[0]!

      expect(recorder).toBeNull()
    },
  )

  it('writes the switched files anew for each run, as the core may have dropped some', async () => {
    let request = createDryRunRequest({
      files: [{ file: '/p/a.test.ts', project: '' }],
    })
    let plans: object[] = []
    vi.mocked(runBunFile).mockImplementation(async (_, { file, plan }) => {
      plans.push(JSON.parse(await readFile(plan, 'utf8')) as object)
      return createOutcome(file)
    })
    await runDry(handle, request)
    handle.context.files = []
    await runDry(handle, request)

    expect(plans.map(plan => Object.keys(plan))).toStrictEqual([
      ['/p/src/a.ts'],
      [],
    ])
  })

  it('runs as many processes at once as the session has workers', async () => {
    let running = 0
    let most = 0
    vi.mocked(runBunFile).mockImplementation(async (_, { file }) => {
      running += 1
      most = Math.max(most, running)
      await Promise.resolve()
      running -= 1
      return createOutcome(file)
    })
    handle.workers = 2
    await runDry(handle, createDryRunRequest({}))

    expect(most).toBe(2)
  })

  it('switches nothing in a plain dry run, and keeps what the last one with switched files left', async () => {
    handle.state.plan = '/w/plan.json'
    mockRuns()

    await runDry(handle, createDryRunRequest({ instrumented: false }))

    let [, { plan }] = vi.mocked(runBunFile).mock.calls[0]!

    expect(plan).toBe(
      path.join(handle.context.workDirectory, 'plain', 'plan.json'),
    )
    expect(JSON.parse(await readFile(plan, 'utf8'))).toStrictEqual({})
    expect(handle.state.plan).toBe('/w/plan.json')
    expect(handle.state.dry).toStrictEqual(new Map())
  })

  it('runs only the files that may load a related one once it knows their modules', async () => {
    handle.state.modules = new Map([
      ['/p/a.test.ts', new Set(['/p/src/a.ts'])],
      ['/p/b.test.ts', new Set(['/p/src/b.ts'])],
    ])
    mockRuns()

    let { files } = await runDry(
      handle,
      createDryRunRequest({ related: ['/p/src/a.ts'] }),
    )

    expect(listRuns()).toStrictEqual(['/p/a.test.ts', '/p/c.test.ts'])
    expect(files).toStrictEqual([])
  })

  it('runs and reports the files that the request names, sorted', async () => {
    mockRuns()

    let { files, tests } = await runDry(
      handle,
      createDryRunRequest({
        files: [
          { file: '/p/c.test.ts', project: '' },
          { file: '/p/a.test.ts', project: '' },
        ],
      }),
    )

    expect(files.map(entry => entry.file)).toStrictEqual([
      '/p/a.test.ts',
      '/p/c.test.ts',
    ])
    expect(tests.map(entry => entry.file)).toStrictEqual([
      '/p/a.test.ts',
      '/p/c.test.ts',
    ])
  })

  it('reports files that hung or failed to load whatever they loaded until then', async () => {
    mockRuns({
      '/p/b.test.ts': createBunOutcome(
        [
          { kind: 'start', early: [], time: 0 },
          { file: '/p/b.test.ts', kind: 'load' },
          createBunEnd(),
        ],
        {
          cases: [
            createBunCase('(unhandled error)', {
              message: 'Cannot find module',
              outcome: 'failed',
            }),
          ],
          code: 1,
        },
      ),
      '/p/a.test.ts': createBunOutcome(
        [
          { kind: 'start', early: [], time: 0 },
          createBunOpen({ name: 'slow' }),
        ],
        { signal: 'SIGKILL', cases: null, hung: true, code: null },
      ),
    })

    let result = await runDry(
      handle,
      createDryRunRequest({ related: ['/p/src/a.ts'] }),
    )

    expect(result.files).toMatchObject([
      { file: '/p/a.test.ts', loadFailed: true },
      { errors: ['Cannot find module'], file: '/p/b.test.ts' },
    ])
    expect(result.hung).toMatchObject([{ file: '/p/a.test.ts', name: 'slow' }])
    expect(result.files[0]!.dependencies).toStrictEqual(['/p/a.test.ts'])
  })

  it.each([
    [
      { reason: 'error: unknown flag', outside: null, count: 0, early: 0 },
      ' Bun says: error: unknown flag',
    ],
    [{ outside: null, reason: null, count: 0, early: 0 }, ''],
  ])(
    'stops when a process ended before the preload, with what Bun printed: %j',
    async (errors, says) => {
      mockRuns({ '/p/b.test.ts': createBunOutcome([], { code: 1, errors }) })

      await expect(runDry(handle, createDryRunRequest({}))).rejects.toThrow(
        new Error(
          `The test process of b.test.ts exited with code 1 before mootant set up its module hooks.${says}`,
        ),
      )
    },
  )

  it.each([
    [{ code: 1 }, 'exited with code 1 before'],
    [
      { signal: 'SIGKILL', code: null, hung: true },
      'ran past its time limit of 60 s and was stopped before',
    ],
  ] as const)(
    'starts no other file after one that ended before the preload: %j',
    async (fields, ended) => {
      handle.workers = 1
      mockRuns({ '/p/a.test.ts': createBunOutcome([], fields) })

      await expect(
        runDry(
          handle,
          createDryRunRequest({ timeouts: { file: 60_000, test: 1000 } }),
        ),
      ).rejects.toThrow(
        `The test process of a.test.ts ${ended} mootant set up its module hooks.`,
      )
      expect(listRuns()).toStrictEqual(['/p/a.test.ts'])
    },
  )

  it('stops when a switched file loads before the preload', async () => {
    mockRuns({
      '/p/b.test.ts': createBunOutcome([
        { early: ['/p/src/a.ts'], kind: 'start', time: 0 },
      ]),
    })

    await expect(runDry(handle, createDryRunRequest({}))).rejects.toThrow(
      'src/a.ts loads before mootant in b.test.ts, so mootant cannot switch its mutants.',
    )
  })

  it('stops when it cannot read what Bun tells of the tests', async () => {
    mockRuns({
      '/p/b.test.ts': createBunOutcome([
        { kind: 'start', early: [], time: 0 },
        { file: '/p/b.test.ts', kind: 'load' },
        createBunTry({ name: 't' }),
      ]),
    })

    await expect(runDry(handle, createDryRunRequest({}))).rejects.toThrow(
      'mootant cannot read what Bun 1.5.0 tells of b.test.ts: no test "t" in the report, which ran. Its verdicts would be wrong, so the run stops.',
    )
  })

  it('tells of switched files whose text on the disk is another one', async () => {
    mockRuns({
      '/p/b.test.ts': createOutcome('/p/b.test.ts', {
        records: [{ file: '/p/src/a.ts', kind: 'mismatched' }],
        end: { past: ['/p/src/a.ts'] },
      }),
    })

    await expect(
      runDry(handle, createDryRunRequest({})),
    ).resolves.toMatchObject({
      mismatched: ['/p/src/a.ts'],
      unserved: [],
      outside: [],
      served: [],
    })
  })

  it('names the first test that loads a switched file past mootant when none loads it switched', async () => {
    let end = { past: ['/p/src/a.ts'] }
    mockRuns({
      '/p/b.test.ts': createOutcome('/p/b.test.ts', { end }),
      '/p/c.test.ts': createOutcome('/p/c.test.ts', { end }),
    })

    await expect(
      runDry(handle, createDryRunRequest({})),
    ).resolves.toMatchObject({
      unserved: [
        {
          reason:
            'b.test.ts loads it past mootant, as a plugin of the project reads it in a way of its own, no plugin compiles it, bun build made it, or its name has a colon or a query that Bun asks no plugin about',
          file: '/p/src/a.ts',
        },
      ],
      outside: [],
      served: [],
    })
    expect(handle.state.warnings.size).toBe(0)
  })

  it('forgets such a file once the test ran again and loaded it switched', async () => {
    let request = createDryRunRequest({
      files: [{ file: '/p/b.test.ts', project: '' }],
    })
    mockRuns({
      '/p/b.test.ts': createOutcome('/p/b.test.ts', {
        end: { past: ['/p/src/a.ts'] },
      }),
    })
    await runDry(handle, request)
    mockRuns({
      '/p/b.test.ts': createOutcome('/p/b.test.ts', {
        records: [{ file: '/p/src/a.ts', kind: 'served' }],
      }),
    })

    await expect(runDry(handle, request)).resolves.toMatchObject({
      served: ['/p/src/a.ts'],
      unserved: [],
      outside: [],
    })
    expect(handle.state.warnings.size).toBe(0)
  })

  it('counts the mutants of such a file as run outside, with a warning, when another test loads it switched', async () => {
    handle.context = {
      ...handle.context,
      files: [
        ...handle.context.files,
        {
          switched: 'x("111111111111") + x("000000000000")',
          file: '/p/src/b.ts',
          original: 'o',
        },
      ],
    }
    mockRuns({
      '/p/a.test.ts': createOutcome('/p/a.test.ts', {
        records: [
          { file: '/p/src/b.ts', kind: 'served' },
          { file: '/p/src/a.ts', kind: 'served' },
        ],
      }),
      '/p/b.test.ts': createOutcome('/p/b.test.ts', {
        end: { past: ['/p/src/b.ts'] },
      }),
    })

    let result = await runDry(handle, createDryRunRequest({}))

    expect(result).toMatchObject({
      outside: ['000000000000', '111111111111'],
      served: ['/p/src/a.ts', '/p/src/b.ts'],
      unserved: [],
    })
    expect([...handle.state.warnings.values()]).toStrictEqual([
      {
        message:
          'b.test.ts loads src/b.ts past mootant, as a plugin of the project reads it in a way of its own, no plugin compiles it, bun build made it, or its name has a colon or a query that Bun asks no plugin about, while other imports load it switched.',
        code: 'never-served',
        severity: 'warning',
        file: 'src/b.ts',
        column: null,
        line: null,
      },
    ])
  })
})
