import type { PluginRegister, PluginBuilder } from 'bun'
import type { BunTestApi, BunTask } from 'bun:test'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'
import type { BunUnit } from '../../../../adapters/bun/types/bun-unit'

import { printReachedMarker } from '../../../../adapters/bun/preload/print-reached-marker'
import { installMutantRuntime } from '../../../../core/runtime/install-mutant-runtime'
import { trackBunReads } from '../../../../adapters/bun/preload/track-bun-reads'
import { startBunUnit } from '../../../../adapters/bun/preload/start-bun-unit'
import { wrapSpawners } from '../../../../adapters/bun/preload/wrap-spawners'
import { trackInputs } from '../../../../adapters/shared/track-inputs'
import { createBunContext } from '../../../helpers/create-bun-context'
import { createFakeBun } from '../../../helpers/create-fake-bun'

vi.mock(import('../../../../adapters/shared/track-inputs'), () => ({
  trackInputs: vi.fn(() => ({
    follow: () => ({
      environment: ['A'],
      writes: false,
      modified: [],
      files: [],
    }),
    stop: () => ({
      environment: ['A'],
      writes: false,
      modified: [],
      files: [],
    }),
    owns: (file: string) => file.endsWith('/written.ts'),
    skipped: new Set<string>(),
    files: new Set<string>(),
    temporary: () => false,
    real: { REAL: '1' },
    writes: () => false,
    change: () => {},
    write: () => {},
    read: () => {},
  })),
}))

/**
 * Gives these tests a runtime of their own: when mootant tests itself, that of
 * the process belongs to the run around them.
 */
vi.mock(import('../../../../core/runtime/install-mutant-runtime'), async () => {
  let { createMutantRuntime } =
    await import('../../../../core/runtime/create-mutant-runtime')
  return { installMutantRuntime: vi.fn(createMutantRuntime) }
})

vi.mock(import('../../../../adapters/bun/preload/wrap-spawners'), () => ({
  wrapSpawners: vi.fn<typeof wrapSpawners>(),
}))

vi.mock(import('../../../../adapters/bun/preload/track-bun-reads'), () => ({
  trackBunReads: vi.fn<typeof trackBunReads>(),
}))

vi.mock(
  import('../../../../adapters/bun/preload/print-reached-marker'),
  () => ({ printReachedMarker: vi.fn<typeof printReachedMarker>() }),
)

/**
 * Exit code of the test process, which some tests replace.
 */
let { exitCode } = process

/**
 * Temporary directory of the current test, the root of its project.
 */
let directory = ''

/**
 * Hook of mootant's plugin that gives the texts of modules.
 */
let load: Parameters<PluginBuilder['onLoad']>[1]

/**
 * Hook of mootant's plugin that Bun asks what a name stands for.
 */
let resolve: Parameters<PluginBuilder['onResolve']>[1]

/**
 * Listener that mootant adds to the exit of the process.
 */
let exit: (code: number) => void

/**
 * Functions of `bun:test`, which keep the hooks that mootant registers.
 */
let api = {
  aroundEach: vi.fn<BunTestApi['aroundEach']>(),
  afterAll: vi.fn<BunTestApi['afterAll']>(),
  expect: () => ({}),
}

/**
 * Starts a unit of a project whose file `a.ts` has the mutant `m`.
 *
 * @param fields - Fields that differ from those of a dry run.
 * @param loaded - Files that Bun had loaded before the preload.
 */
async function start(
  fields: Partial<BunUnit>,
  loaded: string[] = [],
): Promise<void> {
  let file = path.join(directory, 'a.ts')
  let entry = path.join(directory, 'a.json')
  await writeFile(file, 'original')
  await writeFile(
    entry,
    JSON.stringify({ original: 'original', switched: 'switched', file }),
  )
  await writeFile(
    path.join(directory, 'plan.json'),
    JSON.stringify({ [file]: entry }),
  )
  await writeFile(path.join(directory, 'out.jsonl'), '')
  startBunUnit(
    {
      bun: createFakeBun({
        plugin: Object.assign(
          ({ setup }: Parameters<PluginRegister>[0]) => {
            setup({
              onResolve: (_constraints, answer) => {
                resolve = answer
              },
              onLoad: (_constraints, answer) => {
                load = answer
              },
              module: () => {},
            })
          },
          { clearAll: () => {} },
        ),
      }),
      cache: { '/p/addon.node': {}, [file]: {} },
      load: () => null,
      ...api,
    },
    {
      plan: path.join(directory, 'plan.json'),
      out: path.join(directory, 'out.jsonl'),
      directory: '/work',
      root: directory,
      commonjs: false,
      plugins: false,
      nodeTest: true,
      recorder: null,
      hitLimit: null,
      mutant: null,
      restore: {},
      bail: false,
      mode: 'dry',
      only: null,
      slot: null,
      ...fields,
    },
    loaded,
  )
}

/**
 * Runs a test in the hook that mootant registered around each test.
 *
 * @param body - What the test evaluates; it passes unless the body says
 *   otherwise.
 */
async function runTest(body: (task: BunTask) => void): Promise<void> {
  let [[around]] = api.aroundEach.mock.calls as [
    Parameters<BunTestApi['aroundEach']>,
  ]
  let task: BunTask = {
    fullName: 'a.test.ts > works',
    fullTestName: 'works',
    timeout: 5000,
    name: 'works',
    id: '0_1',
  }
  await around(async () => {
    await Promise.resolve()
    task.result = { state: 'pass' }
    body(task)
  }, createBunContext(task))
}

/**
 * Reads the records of the unit of the current test.
 *
 * @returns Contents of its out file, line by line.
 */
async function readRecords(): Promise<object[]> {
  let text = await readFile(path.join(directory, 'out.jsonl'), 'utf8')
  return text
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line) as object)
}

/**
 * Sends the event of the exit as Bun does, which sets a field before it.
 *
 * @param code - Exit code.
 */
function endProcess(code: number): void {
  Reflect.set(process, '_exiting', true)
  exit(code)
  Reflect.set(process, '_exiting', false)
}

/**
 * Gives the mutant runtime that the unit installed.
 *
 * @returns The runtime of the unit, not of the process.
 */
function getRuntime(): MutantRuntime {
  return vi.mocked(installMutantRuntime).mock.results.at(-1)!
    .value as MutantRuntime
}

describe('startBunUnit', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))
    vi.spyOn(process, 'on').mockImplementation((_event, listener) => {
      exit = listener as typeof exit
      return process
    })
  })

  afterEach(async () => {
    process.exitCode = exitCode
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    await rm(directory, { recursive: true, force: true })
  })

  it('switches the modules of a dry run and writes what its tests cover', async () => {
    let file = path.join(directory, 'a.ts')
    vi.useFakeTimers({ toFake: ['Date'], now: 1000 })
    await start({}, [file, '/p/node_modules/dom/index.js'])
    let answer = load({ path: file })
    let serve = Reflect.get(globalThis, Symbol.for('mootant.served')) as (
      name: string,
    ) => void
    serve(file)
    load({ path: '/p/b.ts' })
    getRuntime().hit('static')
    await runTest(() => {
      getRuntime().hit('m')
    })
    let [[end, endLimit]] = api.afterAll.mock.calls as [
      Parameters<BunTestApi['afterAll']>,
    ]
    end()
    load({ path: '/p/late.ts' })
    let atOnce = await readRecords()
    endProcess(0)
    let records = await readRecords()

    expect(answer).toMatchObject({ loader: 'ts' })
    expect(vi.mocked(trackInputs)).toHaveBeenCalledExactlyOnceWith(
      { directory: '/work', root: directory },
      { ignored: [] },
    )
    expect(endLimit).toStrictEqual({ timeout: 0 })
    expect(api.aroundEach.mock.calls[0]![1]).toStrictEqual({ timeout: 0 })
    expect(records).toMatchObject([
      { early: [file], kind: 'start', time: 1000 },
      { kind: 'load', file },
      { kind: 'served', file },
      { file: '/p/b.ts', kind: 'load' },
      { name: 'works', kind: 'open' },
      { covers: ['m'], failed: false, kind: 'try' },
      {
        required: ['/p/addon.node'],
        environment: ['A'],
        covers: ['static'],
        kind: 'end',
        past: [],
        total: 2,
        hits: 1,
      },
      { file: '/p/late.ts', kind: 'load' },
      { kind: 'exit', hits: 2 },
    ])
    expect(atOnce.at(-1)).toStrictEqual({ file: '/p/late.ts', kind: 'load' })
    expect(vi.mocked(printReachedMarker)).not.toHaveBeenCalled()
  })

  it('leaves out the modules that the code wrote itself', async () => {
    await start({})
    load({ path: '/p/written.ts?fresh=1' })
    endProcess(0)

    await expect(readRecords()).resolves.toMatchObject([
      { kind: 'start' },
      { kind: 'end' },
      { kind: 'exit' },
    ])
  })

  it('writes the reach and marks it among the failures that Bun prints', async () => {
    process.exitCode = 3
    await start({ mode: 'isolated', mutant: 'm' })
    await runTest(() => {
      getRuntime().hit('other')
      getRuntime().hit('m')
      getRuntime().hit('m')
    })
    let records = await readRecords()

    expect(records).toMatchObject([
      { kind: 'start' },
      { kind: 'reached', exitCode: 3, hits: 2 },
      { reached: true, covers: null, kind: 'try' },
    ])
    expect(vi.mocked(printReachedMarker)).toHaveBeenCalledExactlyOnceWith()
  })

  it('tells a test that had failed when its teardown reached the mutant', async () => {
    await start({ mode: 'isolated', mutant: 'm' })
    await runTest(task => {
      task.result = { errors: [new Error('own')], state: 'fail' }
      getRuntime().hit('m')
    })

    await expect(readRecords()).resolves.toMatchObject([
      { kind: 'start' },
      { kind: 'reached' },
      { message: 'own', reached: false, failed: true, kind: 'try' },
    ])
  })

  it('writes the reach also in a test that took the global process away', async () => {
    process.exitCode = 4
    await start({ mode: 'isolated', mutant: 'm' })
    let own = process
    Reflect.deleteProperty(globalThis, 'process')
    getRuntime().hit('m')
    globalThis.process = own

    await expect(readRecords()).resolves.toContainEqual({
      kind: 'reached',
      exitCode: 4,
      hits: 1,
    })
    expect(vi.mocked(printReachedMarker)).toHaveBeenCalledExactlyOnceWith()
  })

  it('listens only to the exit, and only to that of the process', async () => {
    await start({})
    /**
     * As a test of an exit listener of the project emits it.
     */
    exit(0)
    let emitted = await readRecords()
    endProcess(5)
    let records = await readRecords()

    expect(vi.mocked(process.on)).toHaveBeenCalledExactlyOnceWith(
      'exit',
      expect.any(Function),
    )
    expect(emitted).toMatchObject([{ kind: 'start' }])
    expect(records).toMatchObject([
      { kind: 'start' },
      { kind: 'end' },
      { kind: 'exit' },
    ])
  })

  it('writes that the code set no exit code before the reach', async () => {
    process.exitCode = undefined
    await start({ mode: 'isolated', mutant: 'm' })
    getRuntime().hit('m')

    await expect(readRecords()).resolves.toContainEqual({
      kind: 'reached',
      exitCode: null,
      hits: 1,
    })
  })

  it('writes that a unit crossed its limit of evaluations', async () => {
    await start({ mode: 'isolated', mutant: 'm', hitLimit: 1 })
    getRuntime().hit('other')

    expect(() => getRuntime().hit('other')).toThrow(/after 1 evaluations/u)
    await expect(readRecords()).resolves.toMatchObject([
      { kind: 'start' },
      { kind: 'crossed', hits: 2 },
    ])
    expect(vi.mocked(printReachedMarker)).not.toHaveBeenCalled()
  })

  it('gives the code the variables of the project', async () => {
    vi.stubEnv('CI', 'true')
    vi.stubEnv('JEST_WORKER_ID', undefined)
    await start({ restore: { CI: null }, slot: 2 })

    expect(process.env['CI']).toBeUndefined()
    expect(process.env['JEST_WORKER_ID']).toBe('2')
  })

  it('completes what the processes and workers of the tests get once the variables are those of the project and their reads are tracked', async () => {
    let order: string[] = []
    vi.mocked(trackInputs).mockImplementationOnce(() => {
      order.push(`track ${process.env['CI']}`)
      return trackInputs({ directory: '/work', root: '/p' }, { ignored: [] })
    })
    vi.mocked(trackBunReads).mockImplementationOnce(() => {
      order.push('track bun')
    })
    vi.mocked(wrapSpawners).mockImplementationOnce(() => {
      order.push('wrap')
    })
    vi.stubEnv('CI', 'true')
    await start({ recorder: '/m/record-child.js', restore: { CI: 'own' } })

    expect(order).toStrictEqual(['track own', 'track bun', 'wrap'])
    expect(vi.mocked(wrapSpawners)).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ version: '1.5.0' }),
      expect.objectContaining({ recorder: '/m/record-child.js' }),
      { REAL: '1' },
    )
  })

  it('hands what the code only looks for to the tracking', async () => {
    await start({})
    let read = vi.spyOn(vi.mocked(trackInputs).mock.results[0]!.value, 'read')
    resolve({ kind: 'require-resolve', resolveDir: '/p', path: './c.ts' })

    expect(read).toHaveBeenCalledExactlyOnceWith('/p/c.ts')
  })

  it('writes that the code read what cannot be told, and hands the reads past node:fs to the tracking', async () => {
    await start({})
    let [[modules, inputs, tell]] = vi.mocked(trackBunReads).mock.calls as [
      Parameters<typeof trackBunReads>,
    ]
    tell()

    expect(modules).toMatchObject({ bun: { version: '1.5.0' }, ...api })
    expect(inputs).toBe(vi.mocked(trackInputs).mock.results[0]!.value)
    await expect(readRecords()).resolves.toStrictEqual([
      expect.objectContaining({ kind: 'start' }),
      { kind: 'unknown' },
    ])
  })
})
