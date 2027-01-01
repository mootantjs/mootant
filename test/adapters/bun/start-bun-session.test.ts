import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { type ChildProcess, spawn } from 'node:child_process'
import { availableParallelism, tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { AdapterSession } from '../../../types/adapter/adapter-session'
import type { BunRuntime } from '../../../adapters/bun/types/bun-runtime'
import type { SwitchedFile } from '../../../types/adapter/switched-file'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'

import { readPreforkSwitch } from '../../../adapters/shared/read-prefork-switch'
import { describeChildFiles } from '../../../adapters/bun/describe-child-files'
import { stopProcessGroup } from '../../../adapters/shared/stop-process-group'
import { listBunTestFiles } from '../../../adapters/bun/list-bun-test-files'
import { describeOddUnits } from '../../../adapters/bun/describe-odd-units'
import { startBunSession } from '../../../adapters/bun/start-bun-session'
import { getSpareLimit } from '../../../adapters/shared/get-spare-limit'
import { createWarning } from '../../../adapters/shared/create-warning'
import { runIsolated } from '../../../adapters/bun/run-isolated'
import { prepareBun } from '../../../adapters/bun/prepare-bun'
import { writePackage } from '../../helpers/write-package'
import { runDry } from '../../../adapters/bun/run-dry'

vi.mock(import('../../../adapters/shared/read-prefork-switch'), () => ({
  readPreforkSwitch: vi.fn(() => true),
}))

vi.mock(import('../../../adapters/shared/get-spare-limit'), () => ({
  getSpareLimit: vi.fn(() => 2),
}))

vi.mock(import('../../../adapters/bun/prepare-bun'), () => ({
  prepareBun: vi.fn(),
}))

vi.mock(import('../../../adapters/bun/list-bun-test-files'), () => ({
  listBunTestFiles: vi.fn(),
}))

vi.mock(import('../../../adapters/bun/run-isolated'), () => ({
  runIsolated: vi.fn(),
}))

vi.mock(import('../../../adapters/bun/run-dry'), () => ({
  runDry: vi.fn(),
}))

/**
 * Directories of the current test, removed after it.
 */
let directories: string[] = []

/**
 * Processes of the current test, stopped after it.
 */
let sleepers: ChildProcess[] = []

/**
 * Writes a project with a Bun in `node_modules/.bin` and makes a work directory
 * reached through a link.
 *
 * @param test - Test script of the project.
 * @returns Context of a session there and the real path of the work directory.
 */
async function createProject(
  test = 'bun test',
): Promise<{ context: AdapterContext; work: string }> {
  let root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-bun-')))
  let work = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-work-')))
  let link = `${work}-link`
  directories.push(root, work, link)
  await symlink(work, link)
  await writePackage(
    root,
    { scripts: { test } },
    { 'node_modules/.bin/bun': '', 'lib/b.ts': '', 'lib/a.ts': '' },
  )
  return {
    context: { workDirectory: link, concurrency: 2, files: [], root },
    work,
  }
}

/**
 * Starts a Node process that sleeps as the leader of a process group.
 *
 * @returns The process and a promise of the signal that ends it.
 */
function startSleeper(): {
  ended: Promise<NodeJS.Signals | null>
  child: ChildProcess
} {
  let child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    stdio: 'ignore',
    detached: true,
  })
  sleepers.push(child)
  let ended = new Promise<NodeJS.Signals | null>(resolve => {
    child.on('exit', (_code, signal) => {
      resolve(signal)
    })
  })
  return { child, ended }
}

/**
 * Makes what a session knows of the project's Bun.
 *
 * @param fields - What differs from a Bun without preloads.
 * @returns What the mocked preparation resolves with.
 */
function createRuntime(fields: Partial<BunRuntime> = {}): BunRuntime {
  return {
    unitConfig: '/w/unit.json',
    listConfig: '/w/list.json',
    config: '/p/bun.toml',
    binary: '/opt/bun',
    version: '1.5.0',
    revision: 'a',
    macros: false,
    preloads: [],
    setup: [],
    ...fields,
  }
}

/**
 * Reads the live session that a session runs its tests with.
 *
 * @param session - Session whose runs are mocked.
 * @returns The handle of the session.
 */
function readHandle(session: AdapterSession): BunHandle {
  void session.runIsolated({ units: [] })
  let [handle] = vi.mocked(runIsolated).mock.calls.at(-1)!
  return handle
}

describe('startBunSession', () => {
  beforeEach(() => {
    vi.stubEnv('BUN_OPTIONS', undefined)
    vi.mocked(prepareBun).mockResolvedValue(createRuntime())
    vi.mocked(listBunTestFiles).mockResolvedValue(['/p/b.test.ts'])
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.clearAllMocks()
    for (let child of sleepers.splice(0)) {
      stopProcessGroup(child.pid!)
    }
    await Promise.all(
      directories
        .splice(0)
        .map(directory => rm(directory, { recursive: true, force: true })),
    )
  })

  it("starts a session from the test script, with the variables of mootant's process, the script and the options in that order", async () => {
    let { context, work } = await createProject(
      'SCRIPT=script OPTIONS=script bun --smol test --watch --timeout 9 --preload ./a.ts --config=my.toml --files-from=list lib/*.ts',
    )
    vi.stubEnv('PROCESS', 'process')
    vi.stubEnv('SCRIPT', 'process')
    vi.stubEnv('OPTIONS', 'process')
    vi.stubEnv('CI', undefined)
    vi.stubEnv('SCREWDRIVER', undefined)
    vi.stubEnv('MOOTANT_UNIT', '{}')
    let runtime = createRuntime()
    vi.mocked(prepareBun).mockResolvedValue(runtime)
    vi.mocked(listBunTestFiles).mockResolvedValue([
      '/p/b.test.ts',
      '/p/a.test.ts',
    ])

    let session = await startBunSession(context, {
      env: { OPTIONS: 'options' },
    })
    let handle = readHandle(session)

    expect(session).toMatchObject({
      diagnostics: [createWarning('mootant ignores --watch of bun test.')],
      version: '1.5.0',
      workers: 2,
    })
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      '/p/b.test.ts',
      '/p/a.test.ts',
    ])
    expect(handle).toMatchObject({
      env: {
        SCREWDRIVER: 'true',
        OPTIONS: 'options',
        PROCESS: 'process',
        SCRIPT: 'script',
      },
      order: ['/p/b.test.ts', '/p/a.test.ts'],
      state: { reports: 0, count: 0 },
      restore: { SCREWDRIVER: null },
      node: '/opt/bun',
      isolation: null,
      commonjs: false,
      slots: null,
      workers: 2,
      pipe: true,
      spares: 2,
      runtime,
    })
    expect(handle.context).toBe(context)
    expect(getSpareLimit).toHaveBeenCalledWith(2)

    let start = {
      directory: path.join(work, 'bun'),
      groups: handle.groups,
      env: handle.env,
      context,
    }

    expect(prepareBun).toHaveBeenCalledExactlyOnceWith(
      start,
      path.join(context.root, 'node_modules', '.bin', 'bun'),
      expect.objectContaining({ preloads: ['./a.ts'], config: 'my.toml' }),
    )
    expect(listBunTestFiles).toHaveBeenCalledExactlyOnceWith(
      start,
      runtime,
      expect.objectContaining({
        files: ['lib/a.ts', 'lib/b.ts'],
        choice: ['--files-from=list'],
      }),
    )
    expect(existsSync(path.join(work, 'bun', 'report'))).toBe(true)
  })

  it('gives the test processes the flags of the command and the config of the session', async () => {
    let { context } = await createProject('bun --smol test --only src')
    let handle = readHandle(await startBunSession(context, {}))

    expect(handle.args).toStrictEqual([
      '--smol',
      'test',
      '--only',
      '--config=/w/unit.json',
    ])
  })

  it('takes the words of BUN_OPTIONS for flags before those of the command, from the variables of the test processes', async () => {
    let { context } = await createProject('bun test --only --preload ./b.ts')
    vi.stubEnv('BUN_OPTIONS', '--unused')
    let session = await startBunSession(context, {
      env: { BUN_OPTIONS: '--preload=./a.ts --smol' },
    })
    let handle = readHandle(session)

    expect(handle.args.slice(0, 3)).toStrictEqual(['--smol', 'test', '--only'])
    expect(handle.env).not.toHaveProperty('BUN_OPTIONS')
    expect(handle.restore['BUN_OPTIONS']).toBe('--preload=./a.ts --smol')
    expect(vi.mocked(prepareBun).mock.calls[0]![2].preloads).toStrictEqual([
      './a.ts',
      './b.ts',
    ])
  })

  it.each([
    '--timeout 4000',
    '--preload ./a.ts --smol',
    '--smol ./a.ts test',
    '--preload',
  ])(
    'refuses the BUN_OPTIONS %s, with which Bun runs another command, without its value, which may hold a secret',
    async value => {
      let { context } = await createProject()

      await expect(
        startBunSession(context, { env: { BUN_OPTIONS: value } }),
      ).rejects.toThrow(
        new Error(
          'BUN_OPTIONS makes Bun run something else than bun test; write each flag there as one word with its value, such as --timeout=5000.',
        ),
      )
    },
  )

  it('takes a word test of BUN_OPTIONS for the command, and the one after it for a filter', async () => {
    let { context } = await createProject('bun test --only')
    let session = await startBunSession(context, {
      env: { BUN_OPTIONS: 'test --timeout 4000' },
    })

    expect(readHandle(session).args.slice(0, 3)).toStrictEqual([
      '--timeout=4000',
      'test',
      '--only',
    ])
    expect(vi.mocked(listBunTestFiles).mock.calls[0]![2].files).toStrictEqual([
      'test',
    ])
  })

  it('takes the module of BUN_INSPECT_PRELOAD for the last preload', async () => {
    let { context } = await createProject(
      'BUN_INSPECT_PRELOAD=./c.ts bun test --import ./b.ts --preload ./a.ts',
    )
    let handle = readHandle(await startBunSession(context, {}))

    expect(vi.mocked(prepareBun).mock.calls[0]![2].preloads).toStrictEqual([
      './a.ts',
      './b.ts',
      './c.ts',
    ])
    expect(handle.env).not.toHaveProperty('BUN_INSPECT_PRELOAD')
    expect(handle.restore['BUN_INSPECT_PRELOAD']).toBe('./c.ts')
  })

  it('refuses a folder of BUN_OPTIONS that the command does not replace with its own', async () => {
    let options = { env: { BUN_OPTIONS: '--cwd=app' } }
    let { context } = await createProject()

    await expect(startBunSession(context, options)).rejects.toThrow(
      new Error(
        'BUN_OPTIONS makes Bun run in app; take --cwd out of it and run mootant in that folder, with a configuration file of its own there.',
      ),
    )
    await expect(
      startBunSession(context, {
        command: 'cd app && bun test --cwd ..',
        ...options,
      }),
    ).resolves.toMatchObject({ diagnostics: [] })
  })

  it('keeps a dollar sign in BUN_OPTIONS, which no shell reads', async () => {
    let { context } = await createProject()
    let session = await startBunSession(context, {
      env: { BUN_OPTIONS: '--define=A=$B --test-name-pattern=$C' },
    })

    expect(readHandle(session).args.slice(0, 3)).toStrictEqual([
      '--define=A=$B',
      '--test-name-pattern=$C',
      'test',
    ])
    expect(session.diagnostics).toStrictEqual([])
  })

  it('gives the warnings of the command, then those of its flags', async () => {
    let { context } = await createProject('make test')
    let { diagnostics } = await startBunSession(context, {
      env: { BUN_OPTIONS: '--watch' },
    })

    expect(diagnostics).toStrictEqual([
      createWarning(
        "mootant cannot read how the test scripts run Bun, so it runs plain bun test; set the bun adapter's command option to the bun test command.",
      ),
      createWarning('mootant ignores --watch of bun test.'),
    ])
  })

  it('takes the Bun in the PATH of the test processes when the project has none', async () => {
    let { context, work } = await createProject()
    await rm(path.join(context.root, 'node_modules'), { recursive: true })
    let binary = path.join(work, 'bun-of-path', 'bun')
    await mkdir(path.dirname(binary))
    await writeFile(binary, '')
    vi.stubEnv('PATH', '/missing')
    await startBunSession(context, { env: { PATH: path.dirname(binary) } })

    expect(vi.mocked(prepareBun).mock.calls[0]![1]).toBe(binary)
  })

  it('tells what every verdict depends on, with the variables as the tests see them', async () => {
    let { context } = await createProject('LEVEL=1 bun test --env-file=a.env')
    let { root } = context
    vi.stubEnv('SCREWDRIVER', undefined)
    let session = await startBunSession(context, { env: { MODE: 'full' } })
    let inputs = await session.cacheInputs!()

    expect(inputs.settings).toMatchObject({
      env: { MODE: 'full', LEVEL: '1' },
      flags: [[], ['--env-file=a.env']],
      parallel: false,
      revision: 'a',
    })
    expect(inputs.files).toStrictEqual(
      expect.arrayContaining([
        path.join(root, 'node_modules/.bin/bun'),
        path.join(root, 'a.env'),
        '/p/bun.toml',
        '/opt/bun',
      ]),
    )
    expect(inputs.environment!['']).toHaveProperty('MODE')
    expect(inputs.environment!['']).not.toHaveProperty('SCREWDRIVER')
  })

  it('lists the preloads of the project outside node_modules after the test files', async () => {
    let { context } = await createProject()
    vi.mocked(prepareBun).mockResolvedValue(
      createRuntime({ setup: ['/p/setup.ts', '/p/node_modules/a/index.js'] }),
    )
    let session = await startBunSession(context, {})

    await expect(session.listTestFiles()).resolves.toStrictEqual([
      '/p/b.test.ts',
      '/p/setup.ts',
    ])
  })

  it.each<[string, number | null, number]>([
    ['bun test --parallel=5', 3, 3],
    ['bun test --parallel=5', null, 5],
    ['bun test --parallel', null, Math.max(1, availableParallelism() - 1)],
    ['bun test', null, Math.max(1, availableParallelism() - 1)],
    ['bun test', 0, 1],
  ])(
    'runs the test files of %s with a concurrency of %s in %i processes at once',
    async (test, concurrency, workers) => {
      let { context } = await createProject(test)
      let session = await startBunSession({ ...context, concurrency }, {})

      expect(session.workers).toBe(workers)
      expect(readHandle(session).workers).toBe(workers)
    },
  )

  it('has a number for each process under --parallel, and the isolation of the command', async () => {
    let { context } = await createProject('bun test --parallel=5')
    let session = await startBunSession({ ...context, concurrency: 3 }, {})

    expect(readHandle(session)).toMatchObject({
      slots: new Set([1, 2, 3]),
      isolation: '--isolate',
    })
  })

  it('starts no spare process when switched off, or on Windows, where a unit comes in a variable', async () => {
    let { context } = await createProject()
    await writeFile(
      path.join(context.root, 'node_modules', '.bin', 'bun.exe'),
      '',
    )
    vi.mocked(readPreforkSwitch).mockReturnValueOnce(false)

    expect(readHandle(await startBunSession(context, {}))).toMatchObject({
      pipe: true,
      spares: 0,
    })

    let platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      expect(readHandle(await startBunSession(context, {}))).toMatchObject({
        pipe: false,
        spares: 0,
      })
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }
  })

  it('runs the tests with its handle, whose receiver of the output is that of the context', async () => {
    let { context } = await createProject()
    let onOutput = vi.fn<(text: string, file: string | null) => void>()
    let session = await startBunSession({ ...context, onOutput }, {})
    let handle = readHandle(session)
    let request = {
      timeouts: { file: 1, test: 1 },
      instrumented: true,
      repeat: false,
      related: [],
      files: [],
    }
    let onUnitFacts = vi.fn<() => void>()
    await session.dryRun(request)
    await session.runIsolated({ units: [] }, onUnitFacts)

    expect(runDry).toHaveBeenCalledExactlyOnceWith(handle, request)
    expect(runIsolated).toHaveBeenLastCalledWith(
      handle,
      { units: [] },
      onUnitFacts,
    )
    expect(handle.context.onOutput).toBe(onOutput)
    expect(session).not.toHaveProperty('runBatch')
  })

  it('stops the processes that still run when it is closed, and when the run is interrupted', async () => {
    let { context } = await createProject()
    let controller = new AbortController()
    let session = await startBunSession(
      { ...context, signal: controller.signal },
      {},
    )
    let handle = readHandle(session)
    let sleepersOfRun = [startSleeper(), startSleeper()] as const
    handle.groups.add(sleepersOfRun[0].child.pid!)
    controller.abort()

    await expect(sleepersOfRun[0].ended).resolves.toBe('SIGKILL')

    handle.groups.add(sleepersOfRun[1].child.pid!)

    await expect(session.close()).resolves.toStrictEqual([])

    await expect(sleepersOfRun[1].ended).resolves.toBe('SIGKILL')
    expect(handle.groups.size).toBe(0)
  })

  it('gives the warnings of what its runs found when it is closed', async () => {
    let { context } = await createProject()
    let files: SwitchedFile[] = []
    let session = await startBunSession({ ...context, files }, {})
    let { state } = readHandle(session)
    let odd = { first: 'a.test.ts: odd', count: 1 }
    state.warnings.set('a', createWarning('a'))
    state.children.set('/p/a.ts', '/p/a.test.ts')
    state.children.set('/p/b.ts', '/p/b.test.ts')
    state.odd = odd
    /**
     * As after the core dropped `b.ts`, whose switched text broke tests.
     */
    files.push(
      { file: '/p/a.ts', original: '', switched: '' },
      { file: '/p/c.ts', original: '', switched: '' },
    )

    await expect(session.close()).resolves.toStrictEqual([
      createWarning('a'),
      describeChildFiles(new Map([['/p/a.ts', '/p/a.test.ts']]), context.root),
      describeOddUnits(odd, '1.5.0'),
    ])
  })

  it('stops a process that runs before the session has started when the run is interrupted', async () => {
    let { context } = await createProject()
    let controller = new AbortController()
    let sleeper = startSleeper()
    let error = new Error('interrupted')
    vi.mocked(prepareBun).mockImplementation(async ({ groups }) => {
      groups.add(sleeper.child.pid!)
      controller.abort()
      await sleeper.ended
      throw error
    })

    await expect(
      startBunSession({ ...context, signal: controller.signal }, {}),
    ).rejects.toThrow(error)
    await expect(sleeper.ended).resolves.toBe('SIGKILL')
  })

  it('refuses to run in Bun itself', async () => {
    let { context } = await createProject()
    let versions = Object.getOwnPropertyDescriptor(process, 'versions')!
    Object.defineProperty(process, 'versions', {
      value: { ...process.versions, bun: '1.5.0' },
      configurable: true,
    })
    try {
      await expect(startBunSession(context, {})).rejects.toThrow(
        new Error(
          'The bun adapter runs on Node.js, but Bun runs mootant; install Node.js if the PATH has none, and start mootant with it, so without --bun and without bun = true under [run] in bunfig.toml.',
        ),
      )
    } finally {
      Object.defineProperty(process, 'versions', versions)
    }
  })
})
