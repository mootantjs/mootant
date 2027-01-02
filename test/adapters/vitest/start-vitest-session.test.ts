import type { TestSequencerConstructor } from 'vitest/node'
import type { Writable } from 'node:stream'

import {
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { BaseSequencer } from 'vitest/node'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'

import { checkProjectsReached } from '../../../adapters/vitest/check-projects-reached'
import { findComputedImports } from '../../../adapters/vitest/find-computed-imports'
import { startVitestSession } from '../../../adapters/vitest/start-vitest-session'
import { createForksPool } from '../../../adapters/vitest/create-forks-pool'
import { getCacheInputs } from '../../../adapters/vitest/get-cache-inputs'
import { createTestRuntime } from '../../helpers/create-test-runtime'
import { detectVitest } from '../../../adapters/vitest/detect-vitest'
import { runIsolated } from '../../../adapters/vitest/run-isolated'
import { runBatch } from '../../../adapters/vitest/run-batch'
import { runDry } from '../../../adapters/vitest/run-dry'

/**
 * Mutant runtime of the current test, a new one for each. When mootant tests
 * itself, that of the process belongs to the run around these tests, which sets
 * its coverage.
 */
let runtime: MutantRuntime

vi.mock(import('../../../core/runtime/install-mutant-runtime'), () => ({
  installMutantRuntime: () => runtime,
}))

vi.mock(import('../../../adapters/vitest/detect-vitest'), () => ({
  detectVitest: vi.fn(),
}))

vi.mock(
  import('../../../adapters/vitest/create-forks-pool'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createForksPool: vi.fn(actual.createForksPool) }
  },
)

vi.mock(import('../../../adapters/vitest/check-projects-reached'), () => ({
  checkProjectsReached: vi.fn(() => null),
}))

vi.mock(import('../../../adapters/vitest/run-dry'), () => ({
  runDry: vi.fn(),
}))

vi.mock(import('../../../adapters/vitest/find-computed-imports'), () => ({
  findComputedImports: vi.fn(() => Promise.resolve([])),
}))

vi.mock(import('../../../adapters/vitest/run-batch'), () => ({
  runBatch: vi.fn(),
}))

vi.mock(import('../../../adapters/vitest/run-isolated'), () => ({
  runIsolated: vi.fn(),
}))

vi.mock(import('../../../adapters/vitest/get-cache-inputs'), () => ({
  getCacheInputs: vi.fn(() => ({ settings: null, files: [] })),
}))

/**
 * Global hook the fake `vitest/node` module calls.
 */
const HOOK = '__mootantCreateVitest'

/**
 * Files of the project's Vitest that the runner imports.
 */
const MODULES = {
  runtime: '/vitest/dist/runtime.js',
  vitest: '/vitest/dist/index.js',
}

let context: AdapterContext = {
  workDirectory: '/work',
  concurrency: null,
  root: '/project',
  files: [],
}

/**
 * Reads the variables Vitest's command line sets before it creates Vitest.
 *
 * @returns Values of `NODE_ENV`, `TEST` and `VITEST`, null for those not set.
 */
function readVariables(): (string | null)[] {
  return ['NODE_ENV', 'TEST', 'VITEST'].map(name => process.env[name] ?? null)
}

describe('startVitestSession', () => {
  let directory: string
  let node: string
  let vitest: {
    projects: {
      config: { globalSetup: string[]; setupFiles: string[]; include: string[] }
    }[]
    config: {
      sequence: { sequencer: TestSequencerConstructor }
      maxWorkers: number
    }
    state?: { idMap: Map<string, { file: { filepath: string } }> }
    globTestSpecifications(): Promise<{ moduleId: string }[]>
    close(): Promise<void>
    version: string
  }
  let createVitest = vi.fn()

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-session-'))
    node = path.join(directory, 'node.mjs')
    await writeFile(
      node,
      `export function createVitest(...args) { return globalThis.${HOOK}(...args) }\nexport class ForksPoolWorker { name = 'forks' }\n`,
    )
    Reflect.set(globalThis, HOOK, createVitest)
  })

  beforeEach(() => {
    runtime = createTestRuntime()
    vitest = {
      projects: [
        {
          config: {
            globalSetup: ['/global.ts'],
            include: ['**/*.test.ts'],
            setupFiles: ['/setup.ts'],
          },
        },
        {
          config: {
            include: ['**/*.test.ts', 'e2e/**/*.ts'],
            setupFiles: ['/setup.ts'],
            globalSetup: [],
          },
        },
      ],
      globTestSpecifications: () =>
        Promise.resolve([{ moduleId: '/test/a.test.ts' }]),
      config: { sequence: { sequencer: BaseSequencer }, maxWorkers: 2 },
      close: vi.fn(() => Promise.resolve()),
      version: '5.0.4',
    }
    createVitest.mockReset().mockResolvedValue(vitest)
    vi.stubEnv('NODE_ENV', undefined)
    vi.stubEnv('VITEST', undefined)
    vi.stubEnv('TEST', undefined)
    vi.mocked(detectVitest).mockResolvedValue({
      modules: MODULES,
      version: '5.0.4',
      available: true,
      node,
    })
  })

  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    Reflect.deleteProperty(globalThis, HOOK)
    await rm(directory, { recursive: true })
  })

  it('starts Vitest with mootant settings and exposes the session', async () => {
    let computed = [{ moduleId: '/test/a.test.ts' }]
    vi.mocked(findComputedImports).mockResolvedValueOnce(computed as never)
    let session = await startVitestSession(context, {})
    let [options, overrides, streams] = createVitest.mock.calls[0] as [
      Record<string, unknown>,
      { plugins: { name: string }[] },
      object,
    ]

    expect(options).toStrictEqual({
      coverage: { enabled: false },
      passWithNoTests: true,
      fsModuleCache: false,
      root: '/project',
      reporters: [],
      watch: false,
      cache: false,
      bail: 0,
    })
    expect(overrides.plugins.map(plugin => plugin.name)).toStrictEqual([
      'mootant',
    ])
    expect(streams).toStrictEqual({})
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      '/test/a.test.ts',
      '/setup.ts',
      '/global.ts',
    ])
    expect(session.diagnostics).toStrictEqual([])
    expect(session.workers).toBe(2)
    expect(session.version).toBe('5.0.4')

    let request = {
      timeouts: { file: 100, test: 50 },
      related: ['/src/a.ts'],
      instrumented: true,
      repeat: true,
      files: null,
    }
    await session.dryRun(request)
    let onUnitFacts = vi.fn<() => void>()
    await session.runBatch({ units: [] }, onUnitFacts)
    await session.runIsolated({ units: [] }, onUnitFacts)
    await expect(session.cacheInputs!()).resolves.toStrictEqual({
      settings: null,
      files: [],
    })
    let [handle] = vi.mocked(runDry).mock.calls[0]!
    let [projects, reached] = vi.mocked(checkProjectsReached).mock.lastCall!
    let worker = handle.state.pool.createPoolWorker({
      distPath: '/vitest/dist',
      execArgv: [],
      env: {},
    } as never)

    expect(runDry).toHaveBeenCalledWith(handle, request)
    expect(findComputedImports).toHaveBeenCalledWith([
      { moduleId: '/test/a.test.ts' },
    ])
    expect(handle.state.computedImports).toBe(computed)
    expect(runBatch).toHaveBeenCalledWith(handle, { units: [] }, onUnitFacts)
    expect(runIsolated).toHaveBeenCalledWith(handle, { units: [] }, onUnitFacts)
    expect(getCacheInputs).toHaveBeenCalledWith(
      vitest,
      handle.state.environment,
      'test',
    )
    expect(handle.vitest).toBe(vitest)
    expect(projects).toBe(vitest.projects)
    expect(reached).toBe(handle.state.reached)
    expect(vitest.config.sequence.sequencer).not.toBe(BaseSequencer)
    expect(runtime.coverage).toBe(handle.state.outside)
    /**
     * The pool wraps the forks worker of the project's Vitest.
     */
    expect(handle.state.pool.name).toBe('mootant-forks')
    expect(worker.name).toBe('forks')
    expect(createForksPool).toHaveBeenCalledWith(
      { ForksPoolWorker: expect.any(Function) as unknown, modules: MODULES },
      expect.any(Map),
      expect.any(Boolean),
    )

    let drain = vi.spyOn(handle.state.pool, 'drain')
    vi.mocked(vitest.close).mockImplementationOnce(() => {
      expect(drain).toHaveBeenCalledExactlyOnceWith()
      return Promise.resolve()
    })
    await session.close()
    await session.close()

    expect(vitest.close).toHaveBeenCalledExactlyOnceWith()
    expect(drain).toHaveBeenCalledExactlyOnceWith()
    expect(runtime.coverage).toBeNull()
  })

  it('drops the listeners of SIGINT and SIGTERM that Vitest adds as it starts, and refuses workers once the run is interrupted', async () => {
    let controller = new AbortController()
    /**
     * Stands for the listener with which Vitest ends the process.
     */
    function onExit(): void {}
    createVitest.mockImplementationOnce(() => {
      process.once('SIGINT', onExit)
      process.once('SIGTERM', onExit)
      return Promise.resolve(vitest)
    })
    let session = await startVitestSession(
      { ...context, signal: controller.signal },
      {},
    )
    await session.dryRun({
      timeouts: { file: 100, test: 50 },
      instrumented: true,
      repeat: false,
      related: [],
      files: null,
    })
    let [handle] = vi.mocked(runDry).mock.calls.at(-1)!
    let worker = handle.state.pool.createPoolWorker({
      distPath: '/vitest/dist',
      execArgv: [],
      env: {},
    } as never)
    controller.abort()

    expect(process.listeners('SIGINT')).not.toContain(onExit)
    expect(process.listeners('SIGTERM')).not.toContain(onExit)
    await expect(worker.start()).rejects.toThrow(
      'The run was interrupted, so mootant starts no Vitest worker.',
    )

    await session.close()
  })

  it('hands console calls with their test files and what Vitest and its workers write to onOutput', async () => {
    let output: [string, string | null][] = []
    vitest.state = {
      idMap: new Map([
        ['t1', { file: { filepath: '/project/test/a.test.ts' } }],
      ]),
    }
    let session = await startVitestSession(
      {
        ...context,
        onOutput: (text, file) => {
          output.push([text, file])
        },
      },
      {},
    )
    let [options, , streams] = createVitest.mock.calls[0] as [
      {
        reporters: {
          onUserConsoleLog(log: { content: string; taskId?: string }): void
        }[]
      },
      unknown,
      { stderr: Writable; stdout: Writable },
    ]
    options.reporters[0]!.onUserConsoleLog({ content: 'log\n', taskId: 't1' })
    options.reporters[0]!.onUserConsoleLog({ content: 'top\n' })
    streams.stdout.write('out\n')
    streams.stderr.write(Buffer.from('Warning: x\n'))
    await new Promise(resolve => {
      setImmediate(resolve)
    })
    await session.close()

    expect(options.reporters).toHaveLength(1)
    expect(output).toStrictEqual([
      ['log\n', '/project/test/a.test.ts'],
      ['top\n', null],
      ['out\n', null],
      ['Warning: x\n', null],
    ])
  })

  it("sets the variables of Vitest's command line after the import of Vitest and before it reads the configuration", async () => {
    let seen: (string | null)[][] = []
    let entry = path.join(directory, 'evaluated.mjs')
    await writeFile(
      entry,
      `export * from './node.mjs'\nglobalThis.${HOOK}.evaluated()\n`,
    )
    vi.mocked(detectVitest).mockResolvedValueOnce({
      modules: MODULES,
      version: '5.0.4',
      available: true,
      node: entry,
    })
    Reflect.set(createVitest, 'evaluated', () => {
      seen.push(readVariables())
    })
    createVitest.mockImplementationOnce(() => {
      seen.push(readVariables())
      return Promise.resolve(vitest)
    })
    let session = await startVitestSession(context, {})
    await session.close()

    expect(seen).toStrictEqual([
      [null, null, null],
      ['test', 'true', 'true'],
    ])
  })

  it.each(['production', ''])(
    'keeps NODE_ENV=%j of the user and replaces TEST and VITEST',
    async value => {
      vi.stubEnv('NODE_ENV', value)
      vi.stubEnv('VITEST', 'no')
      vi.stubEnv('TEST', '0')
      let session = await startVitestSession(context, {})
      await session.close()

      expect(readVariables()).toStrictEqual([value, 'true', 'true'])
    },
  )

  it('tells the cache inputs NODE_ENV from before the configuration loaded, as a module of the project may read it before another one changes it', async () => {
    createVitest.mockImplementationOnce(() => {
      process.env['NODE_ENV'] = 'production'
      return Promise.resolve(vitest)
    })
    let session = await startVitestSession(context, {})
    await session.cacheInputs!()
    await session.close()

    expect(vi.mocked(getCacheInputs).mock.lastCall![2]).toBe('test')
  })

  it('gives the runtime back the coverage set it had when it closes', async () => {
    let earlier = new Set<string>()
    runtime.coverage = earlier
    let session = await startVitestSession(context, {})
    let { coverage } = runtime
    await session.close()

    expect(coverage).not.toBe(earlier)
    expect(runtime.coverage).toBe(earlier)
  })

  it('leaves a coverage set it did not install when it closes', async () => {
    let session = await startVitestSession(context, {})
    let other = new Set<string>()
    runtime.coverage = other
    await session.close()

    expect(runtime.coverage).toBe(other)
  })

  it('passes the configuration file and concurrency', async () => {
    let session = await startVitestSession(
      { ...context, concurrency: 3 },
      {
        config: 'vitest.unit.ts',
      },
    )
    await session.close()

    expect(createVitest.mock.calls[0]![0]).toMatchObject({
      config: path.resolve('/project', 'vitest.unit.ts'),
      maxWorkers: 3,
    })
  })

  it('rejects a missing or unsupported Vitest', async () => {
    vi.mocked(detectVitest).mockResolvedValueOnce({
      available: false,
      modules: null,
      version: null,
      node: null,
    })

    await expect(startVitestSession(context, {})).rejects.toThrow(
      'Vitest is not installed in /project.',
    )

    vi.mocked(detectVitest).mockResolvedValueOnce({
      available: false,
      version: '4.1.0',
      modules: null,
      node: null,
    })

    await expect(startVitestSession(context, {})).rejects.toThrow(
      'mootant runs Vitest 5, but /project has Vitest 4.1.0. See https://mootant.org/guide/compatibility#vitest for supported versions.',
    )
    expect(createVitest).not.toHaveBeenCalled()
  })

  it('rejects a project without test files and closes Vitest', async () => {
    vitest.globTestSpecifications = () => Promise.resolve([])

    await expect(startVitestSession(context, {})).rejects.toThrow(
      'No test files match the include patterns of Vitest ("**/*.test.ts", "e2e/**/*.ts"); set vitestAdapter({ config }) or fix the patterns.',
    )
    expect(vitest.close).toHaveBeenCalledExactlyOnceWith()
  })

  it('closes Vitest when a project is not supported', async () => {
    createVitest.mockImplementation(
      (
        _options: unknown,
        overrides: {
          plugins: { configureVitest(context: { project: unknown }): void }[]
        },
      ) => {
        overrides.plugins[0]!.configureVitest({
          project: {
            config: {
              typecheck: { enabled: false },
              browser: { enabled: true },
              experimental: {},
            },
            name: '',
          },
        })
        return Promise.resolve(vitest)
      },
    )

    await expect(startVitestSession(context, {})).rejects.toThrow(
      'browser mode',
    )
    expect(vitest.close).toHaveBeenCalledExactlyOnceWith()
  })

  it('closes Vitest when it did not hand a project to the plugin', async () => {
    vi.mocked(checkProjectsReached).mockReturnValueOnce(
      'Vitest did not hand project "a" to mootant.',
    )

    await expect(startVitestSession(context, {})).rejects.toThrow(
      'Vitest did not hand project "a" to mootant.',
    )
    expect(vitest.close).toHaveBeenCalledExactlyOnceWith()
  })
})
