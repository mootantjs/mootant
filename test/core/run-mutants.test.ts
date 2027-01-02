import {
  writeFile,
  readFile,
  realpath,
  mkdtemp,
  symlink,
  utimes,
  mkdir,
  stat,
  rm,
} from 'node:fs/promises'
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
import { writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { IsolatedPlan } from '../../types/adapter/isolated-plan'
import type { RunCacheFile } from '../../types/cache/run-cache-file'
import type { CacheInputs } from '../../types/adapter/cache-inputs'
import type { DrySnapshot } from '../../types/cache/dry-snapshot'
import type { FakeWorld } from '../helpers/create-fake-adapter'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { RunConfig } from '../../types/config/run-config'
import type { RunEvent } from '../../types/run/run-event'

import { createSwitchedFiles } from '../../core/instrument/create-switched-files'
import { getDrySnapshotPath } from '../../core/cache/get-dry-snapshot-path'
import { saveDrySnapshot } from '../../core/cache/save-dry-snapshot'
import { hashProjectTree } from '../../core/cache/hash-project-tree'
import { readChangedLines } from '../../core/git/read-changed-lines'
import { createFakeAdapter } from '../helpers/create-fake-adapter'
import { waitForSignals } from '../../core/run/wait-for-signals'
import { locatePackage } from '../../core/files/locate-package'
import { saveRunCache } from '../../core/cache/save-run-cache'
import { getCachePath } from '../../core/cache/get-cache-path'
import { createBuiltIns } from '../helpers/create-built-ins'
import { loadConfig } from '../../core/config/load-config'
import { listMutants } from '../../core/list-mutants'
import { runMutants } from '../../core/run-mutants'

vi.mock(import('../../core/config/load-config'), () => ({
  loadConfig: vi.fn(),
}))

vi.mock(import('../../core/git/read-changed-lines'), () => ({
  readChangedLines: vi.fn(),
}))

vi.mock(
  import('../../core/instrument/create-switched-files'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createSwitchedFiles: vi.fn(actual.createSwitchedFiles) }
  },
)

vi.mock(import('../../core/cache/save-dry-snapshot'), async importOriginal => {
  let actual = await importOriginal()
  return { saveDrySnapshot: vi.fn(actual.saveDrySnapshot) }
})

vi.mock(import('../../core/cache/save-run-cache'), async importOriginal => {
  let actual = await importOriginal()
  return { saveRunCache: vi.fn(actual.saveRunCache) }
})

/**
 * Real path of the temporary project of the tests.
 */
let root = ''

/**
 * Ids of the pending mutants of each source file, by display path.
 */
let ids: Record<string, string[]> = {}

/**
 * Runs the mutants of the project with a fake adapter and a signal, as `run`
 * does, and catches what the run rejects with.
 *
 * @param world - Builds the simulated tests of the project with the controller
 *   of the signal, so they can abort it.
 * @param options - Builds options of the run that differ, with the controller.
 * @returns The controller, the fake adapter and the rejection, or undefined.
 */
async function interrupt(
  world: (controller: AbortController) => FakeWorld,
  options: (
    controller: AbortController,
  ) => Partial<Parameters<typeof runMutants>[0]> = () => ({}),
): Promise<{
  fake: ReturnType<typeof createFakeAdapter>
  controller: AbortController
  error: unknown
}> {
  let controller = new AbortController()
  let fake = createFakeAdapter(world(controller))
  if (vi.mocked(loadConfig).getMockImplementation() === undefined) {
    vi.mocked(loadConfig).mockResolvedValue(null)
  }
  let error: unknown
  try {
    await runMutants({
      builtIns: createBuiltIns('fake', fake.adapter),
      signal: controller.signal,
      paths: ['src'],
      cwd: root,
      ...options(controller),
    })
  } catch (error_) {
    error = error_
  }
  return { controller, error, fake }
}

/**
 * Runs the mutants of the project with a fake adapter, without a configuration
 * file unless the test set one.
 *
 * @param world - Simulated tests of the project.
 * @param options - Options of the run that differ from the defaults: the `src`
 *   paths and the fake adapter as the only built-in, detected.
 * @returns Result of the run and the fake adapter.
 */
async function run(
  world: FakeWorld,
  options: Partial<Parameters<typeof runMutants>[0]> = {},
): Promise<{
  result: Awaited<ReturnType<typeof runMutants>>
  fake: ReturnType<typeof createFakeAdapter>
}> {
  let fake = createFakeAdapter(world)
  if (vi.mocked(loadConfig).getMockImplementation() === undefined) {
    vi.mocked(loadConfig).mockResolvedValue(null)
  }
  let result = await runMutants({
    builtIns: createBuiltIns('fake', fake.adapter),
    paths: ['src'],
    cwd: root,
    ...options,
  })
  return { result, fake }
}

/**
 * Makes the project use a configuration file with the given run settings.
 *
 * @param settings - Run settings of the configuration.
 */
function useRunConfig(settings: RunConfig): void {
  vi.mocked(loadConfig).mockResolvedValue({
    file: path.join(root, 'mootant.config.js'),
    config: { run: settings },
    directory: root,
  })
}

describe('runMutants', () => {
  beforeAll(async () => {
    root = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-run-mutants-')),
    )
    await mkdir(path.join(root, 'src'))
    await writeFile(
      path.join(root, 'src/math.ts'),
      'export function add(a: number, b: number): number {\n  return a + b\n}\n',
    )
    await writeFile(
      path.join(root, 'src/flag.ts'),
      'export let ratio = 2 * 3\n// mootant-ignore-next-line: shown elsewhere\nexport let size = 4 - 1\n',
    )
    await writeFile(
      path.join(root, 'src/card.astro'),
      '---\nlet n = 1 + 2\n---\n',
    )
    await mkdir(path.join(root, 'ui'))
    await writeFile(path.join(root, 'ui/badge.svelte'), '<p>{1 + 2}</p>\n')
    await mkdir(path.join(root, 'view'))
    await writeFile(
      path.join(root, 'view/badge.vue'),
      '<template><p>{{ 1 + 2 }}</p></template>\n',
    )
    vi.mocked(loadConfig).mockResolvedValue(null)
    let listed = await listMutants({ paths: ['src'], cwd: root })
    ids = Object.fromEntries(
      listed.files.map(file => [
        file.file,
        file.mutants
          .filter(mutant => mutant.status === 'Pending')
          .map(mutant => mutant.id),
      ]),
    )
  })

  beforeEach(() => {
    vi.mocked(loadConfig).mockReset()
    vi.mocked(createSwitchedFiles).mockClear()
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('decides every covered mutant isolated by default', async () => {
    let [add] = ids['src/math.ts']!
    let [ratio, two, three] = ids['src/flag.ts']!
    let { result, fake } = await run({
      tests: [
        {
          freshKills: { [two!]: 'expected 6 to be 5' },
          file: path.join(root, 'test/math.test.ts'),
          kills: { [add!]: 'expected 3 to be -1' },
          covers: [add!, ratio!, two!],
          id: 'math',
        },
      ],
      files: [
        { file: path.join(root, 'test/math.test.ts'), loadCovers: [three!] },
      ],
    })

    expect(fake.calls.dry.map(request => request.repeat)).toStrictEqual([false])
    expect(fake.calls.batch).toStrictEqual([])
    expect(result).toMatchObject({
      runs: { isolated: 2, dry: 1 },
      mode: 'isolated',
    })
    expect(
      result.results.map(({ isolatedBecause, path: route, mutant, status }) => [
        mutant.id,
        status,
        route,
        isolatedBecause,
      ]),
    ).toStrictEqual([
      [ratio, 'Survived', 'isolated', null],
      [two, 'Killed', 'isolated', null],
      [three, 'Survived', 'isolated', 'static'],
      [expect.any(String), 'Ignored', null, null],
      [expect.any(String), 'Ignored', null, null],
      [expect.any(String), 'Ignored', null, null],
      [add, 'Killed', 'isolated', null],
    ])
    expect(result.timing.batch).toBeNull()
    expect(result.unrepeatable).toBeNull()
  })

  it('adds what the adapter tells as it closes to the diagnostics of a run that went through', async () => {
    let [add] = ids['src/math.ts']!
    let teardown: Diagnostic = {
      message: "Jest's global teardown failed.",
      code: 'teardown-failed',
      severity: 'error',
      column: null,
      file: null,
      line: null,
    }
    let { result, fake } = await run({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          kills: { [add!]: 'expected 3 to be -1' },
          covers: [add!],
          id: 'math',
        },
      ],
      closeDiagnostics: [teardown],
    })

    expect(fake.closed).toBe(1)
    expect(result.diagnostics.at(-1)).toStrictEqual(teardown)
  })

  it('closes the adapter of a run that fails and lets the failure through, whatever the close tells', async () => {
    let [add] = ids['src/math.ts']!
    let fake = createFakeAdapter({
      closeDiagnostics: [
        {
          message: "Jest's global teardown failed.",
          code: 'teardown-failed',
          severity: 'error',
          column: null,
          file: null,
          line: null,
        },
      ],
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          covers: [add!],
          dry: 'failing',
          id: 'math',
        },
      ],
    })
    vi.mocked(loadConfig).mockResolvedValue(null)

    await expect(
      runMutants({
        builtIns: createBuiltIns('fake', fake.adapter),
        paths: ['src'],
        cwd: root,
      }),
    ).rejects.toThrow('Tests fail without mutants')
    expect(fake.closed).toBe(1)
  })

  it('lets the failure of a run through when the session then fails to close', async () => {
    let [add] = ids['src/math.ts']!
    let { error, fake } = await interrupt(() => ({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          covers: [add!],
          dry: 'failing',
          id: 'math',
        },
      ],
      closeError: new Error("Jest's workers did not stop."),
    }))

    expect(String(error)).toContain('Tests fail without mutants')
    expect(fake.closed).toBe(1)
  })

  it('rejects with the error of the close when the session of a run that went through fails to close', async () => {
    let [add] = ids['src/math.ts']!
    let closeError = new Error("Jest's workers did not stop.")
    let { error, fake } = await interrupt(() => ({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          covers: [add!],
          id: 'math',
        },
      ],
      closeError,
    }))

    expect(error).toBe(closeError)
    expect(fake.closed).toBe(1)
  })

  it('notes a tie between detected test runners', async () => {
    let [add] = ids['src/math.ts']!
    let fake = createFakeAdapter({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          covers: [add!],
          id: 'math',
        },
      ],
    })
    vi.mocked(loadConfig).mockResolvedValue(null)
    let events: RunEvent[] = []
    let detected = {
      load: () => Promise.resolve(fake.adapter),
      detect: () => Promise.resolve(true),
    }

    let result = await runMutants({
      builtIns: Object.fromEntries([
        ['fake', detected],
        ['other', detected],
      ]),
      onProgress: event => {
        events.push(event)
      },
      mutantIds: [add!],
      paths: ['src'],
      cwd: root,
    })

    expect(result.runner).toBe('fake')
    expect(events.filter(event => event.kind === 'note')).toStrictEqual([
      {
        message:
          'Found several test runners (fake, other) and used fake; set run.runner to choose another.',
        kind: 'note',
      },
    ])
  })

  it('runs the mutants of the paths in fast mode and decides them', async () => {
    let [add] = ids['src/math.ts']!
    let [ratio, two, three] = ids['src/flag.ts']!
    let { result, fake } = await run(
      {
        tests: [
          {
            freshKills: { [two!]: 'expected 6 to be 5' },
            file: path.join(root, 'test/math.test.ts'),
            kills: { [add!]: 'expected 3 to be -1' },
            covers: [add!, ratio!, two!],
            id: 'math',
          },
        ],
        files: [
          {
            file: path.join(root, 'test/math.test.ts'),
            loadCovers: [three!],
          },
        ],
      },
      { fast: true },
    )

    expect(fake.context).toMatchObject({ concurrency: null, root })
    expect(fake.context!.files.map(file => file.file)).toStrictEqual([
      path.join(root, 'src/flag.ts'),
      path.join(root, 'src/math.ts'),
    ])
    await expect(stat(fake.context!.workDirectory)).rejects.toThrow('ENOENT')
    expect(fake.closed).toBe(1)
    expect(result).toMatchObject({
      runs: { isolated: 2, batch: 1, dry: 1 },
      preset: 'recommended',
      threshold: null,
      runner: 'fake',
      mode: 'fast',
      root,
    })
    expect(result.files.map(file => file.file)).toStrictEqual([
      'src/flag.ts',
      'src/math.ts',
    ])
    expect(
      result.results.map(({ isolatedBecause, path: route, mutant, status }) => [
        mutant.id,
        status,
        route,
        isolatedBecause,
      ]),
    ).toStrictEqual([
      [ratio, 'Survived', 'isolated', 'batch-survivor'],
      [two, 'Killed', 'isolated', 'batch-survivor'],
      [three, 'Survived', 'isolated', 'static'],
      [expect.any(String), 'Ignored', null, null],
      [expect.any(String), 'Ignored', null, null],
      [expect.any(String), 'Ignored', null, null],
      [add, 'Killed', 'batch', null],
    ])
    expect(result.staticCost).toStrictEqual([
      { file: 'src/flag.ts', duration: 4, mutants: 1, units: 4 },
    ])
    expect(result.tests.map(test => test.id)).toStrictEqual(['math'])
    expect(result.diagnostics).toStrictEqual([
      {
        message:
          'src/card.astro is an Astro component; mootant run does not run Astro components yet.',
        code: 'unsupported-file',
        file: 'src/card.astro',
        severity: 'warning',
        column: null,
        line: null,
      },
    ])
    expect(result.timing.total).toBeGreaterThanOrEqual(result.timing.batch!)
    expect(result.unrepeatable).toStrictEqual([])
  })

  it('counts kills of a run decided on the batch path in its last verdicts', async () => {
    let added = ids['src/math.ts']!
    let events: RunEvent[] = []
    let { result, fake } = await run(
      {
        tests: [
          {
            kills: Object.fromEntries(added.map(id => [id, 'boom'])),
            file: path.join(root, 'test/math.test.ts'),
            covers: added,
            id: 'math',
          },
        ],
      },
      {
        onProgress: event => {
          events.push(event)
        },
        paths: ['src/math.ts'],
        fast: true,
      },
    )

    expect(result.runs).toStrictEqual({ batch: 1, dry: 1 })
    expect(fake.context!.onUnitEnd).toBeTypeOf('function')
    expect(events.findLast(event => event.kind === 'verdicts')).toStrictEqual({
      killed: added.length,
      kind: 'verdicts',
      survived: 0,
      timeout: 0,
      error: 0,
    })
  })

  it('counts nothing as units end without a receiver of progress', async () => {
    let { fake } = await run({ tests: [] }, { paths: ['src/math.ts'] })

    expect(fake.context!.onUnitEnd).toBeUndefined()
  })

  it('selects a mutant by a prefix of its id, reports the warnings of the session first and plans for its workers', async () => {
    let [add] = ids['src/math.ts']!
    let warning: Diagnostic = {
      message: 'pool "threads" changed to "forks".',
      code: 'config-overridden',
      severity: 'warning',
      column: null,
      file: null,
      line: null,
    }
    let { result, fake } = await run(
      {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            id: 'math',
          },
        ],
        diagnostics: [warning],
        version: '5.0.4',
        workers: 4,
      },
      { mutantIds: [add!.slice(0, 6)], concurrency: 2, fast: true },
    )

    expect(result.results.map(({ mutant }) => mutant.id)).toStrictEqual([add])
    expect(result.listedIds).toStrictEqual(
      expect.arrayContaining([add, ...ids['src/flag.ts']!]),
    )
    expect(result.runnerVersion).toBe('5.0.4')
    expect(result.diagnostics).toStrictEqual([warning])
    expect(fake.calls.batch[0]!.concurrency).toBe(4)
  })

  it('hosts every pending mutant of the paths and switches only the files of the selected mutants', async () => {
    let [ratio, ...others] = ids['src/flag.ts']!
    let { result, fake } = await run(
      {
        tests: [
          {
            file: path.join(root, 'test/flag.test.ts'),
            covers: [ratio!, ...others],
            id: 'flag',
          },
        ],
      },
      { mutantIds: [ratio!] },
    )

    expect(result.results.map(({ mutant }) => mutant.id)).toStrictEqual([ratio])
    expect(
      vi
        .mocked(createSwitchedFiles)
        .mock.calls[0]![0].map(file => [
          file.file,
          file.mutants
            .filter(mutant => mutant.status === 'Pending')
            .map(mutant => mutant.id),
        ]),
    ).toStrictEqual([
      ['src/flag.ts', ids['src/flag.ts']],
      ['src/math.ts', ids['src/math.ts']],
    ])
    expect(
      fake.context!.files.map(entry => path.relative(root, entry.file)),
    ).toStrictEqual(['src/flag.ts'])
    expect(fake.calls.isolated.flatMap(call => call.units)).toHaveLength(1)
  })

  it('relates the dry run of some mutants to every file that a run of all of them switches', async () => {
    let [add] = ids['src/math.ts']!
    vi.mocked(readChangedLines).mockResolvedValue({
      files: new Map([[path.join(root, 'src/math.ts'), new Set([2])]]),
      base: 'abc123',
    })
    let note = path.join(root, 'src/note.ts')
    await writeFile(note, '// mootant-ignore-file\nexport let note = 1 + 2\n')
    try {
      let runs = [
        await run({ tests: [] }),
        await run({ tests: [] }, { mutantIds: [add!] }),
        await run({ tests: [] }, { since: 'main' }),
      ]

      /**
       * A run of every mutant switches neither the Astro component nor the file
       * whose mutants are all ignored.
       */
      expect(
        runs.map(({ fake }) => [
          fake.context!.files.map(entry => path.relative(root, entry.file)),
          fake.calls.dry[0]!.related.map(file => path.relative(root, file)),
        ]),
      ).toStrictEqual([
        [
          ['src/flag.ts', 'src/math.ts'],
          ['src/flag.ts', 'src/math.ts'],
        ],
        [['src/math.ts'], ['src/flag.ts', 'src/math.ts']],
        [['src/math.ts'], ['src/flag.ts', 'src/math.ts']],
      ])
    } finally {
      await rm(note)
    }
  })

  it('relates no dry run to a file whose mutants cannot be hosted, whether its mutants run or not', async () => {
    let [add] = ids['src/math.ts']!
    let flag = path.join(root, 'src/flag.ts')
    vi.mocked(readChangedLines).mockResolvedValue({
      files: new Map([[path.join(root, 'src/math.ts'), new Set([2])]]),
      base: 'abc123',
    })
    let host = vi.mocked(createSwitchedFiles).getMockImplementation()!
    vi.mocked(createSwitchedFiles).mockImplementation((files, compilers) => {
      let built = host(files, compilers)
      return {
        diagnostics: [
          ...built.diagnostics,
          {
            message: 'Cannot host the mutants of src/flag.ts.',
            code: 'instrument-error',
            file: 'src/flag.ts',
            severity: 'error',
            column: null,
            line: null,
          },
        ],
        switched: built.switched.filter(entry => entry.file !== flag),
      }
    })
    try {
      let runs = [
        await run({ tests: [] }),
        await run({ tests: [] }, { mutantIds: [add!] }),
        await run({ tests: [] }, { since: 'main' }),
      ]

      /**
       * Only the run that selects the mutants of `src/flag.ts` reports them.
       */
      expect(
        runs.map(({ result, fake }) => [
          fake.context!.files.map(entry => path.relative(root, entry.file)),
          fake.calls.dry[0]!.related.map(file => path.relative(root, file)),
          result.diagnostics
            .filter(diagnostic => diagnostic.code === 'instrument-error')
            .map(diagnostic => diagnostic.file),
        ]),
      ).toStrictEqual([
        [['src/math.ts'], ['src/math.ts'], ['src/flag.ts']],
        [['src/math.ts'], ['src/math.ts'], []],
        [['src/math.ts'], ['src/math.ts'], []],
      ])
    } finally {
      vi.mocked(createSwitchedFiles).mockImplementation(host)
    }
  })

  it('takes paths relative to its directory, runner and settings from the configuration', async () => {
    let [add] = ids['src/math.ts']!
    let fake = createFakeAdapter({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          covers: [add!],
          id: 'math',
        },
      ],
      testFiles: [path.join(root, 'src/flag.ts')],
      batch: false,
    })
    useRunConfig({
      paths: ['src/math.ts', 'src/flag.ts'],
      timeout: { constant: 10, factor: 1 },
      hitLimit: { factor: 2, floor: 5 },
      runner: fake.adapter,
      concurrency: 3,
      threshold: 50,
      fast: true,
    })

    let events: RunEvent[] = []
    let result = await runMutants({
      onProgress: event => {
        events.push(event)
      },
      cwd: path.join(root, 'src'),
      builtIns: {},
      paths: [],
    })

    expect(events.filter(event => event.kind === 'note')).toStrictEqual([
      {
        message:
          'fake has no batch mode, so fast mode runs every mutant isolated, as a run without --fast does.',
        kind: 'note',
      },
    ])
    expect(fake.calls.dry.map(request => request.repeat)).toStrictEqual([false])
    expect(fake.context!.concurrency).toBe(3)
    expect(fake.calls.isolated[0]!.units).toStrictEqual([
      {
        limits: { timeout: 10 + 11, hitLimit: 10 },
        file: path.join(root, 'test/math.test.ts'),
        mutant: add,
        project: '',
      },
    ])
    expect(result.threshold).toBe(50)
    expect(result.mode).toBe('isolated')
    expect(result.timing.batch).toBeNull()
    expect(result.unrepeatable).toBeNull()
    expect(result.results.map(entry => entry.isolatedBecause)).toStrictEqual([
      null,
    ])
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual(
      ['test-file-excluded'],
    )
  })

  it('runs the units of one test file at once only with an adapter that has parallel units', async () => {
    let [ratio, two] = ids['src/flag.ts']!
    /**
     * Runs the two mutants of one test file and lists what the run told the
     * adapter and the progress.
     *
     * @param adapter - Whether the adapter has parallel units, or undefined
     *   when it does not tell.
     * @param options - What the run asks for, over the defaults.
     * @returns Whether the context allowed parallel units and the result says
     *   they ran, the notes and the chains of the isolated round.
     */
    async function runFlag(
      adapter: undefined | boolean,
      options: Partial<Parameters<typeof runMutants>[0]>,
    ): Promise<{
      context: undefined | boolean
      chains: number[][]
      notes: string[]
      ran: boolean
    }> {
      let events: RunEvent[] = []
      let { result, fake } = await run(
        {
          tests: [
            {
              file: path.join(root, 'test/flag.test.ts'),
              covers: [ratio!, two!],
              id: 'flag',
            },
          ],
          parallelUnits: adapter,
        },
        {
          onProgress: event => {
            events.push(event)
          },
          paths: ['src/flag.ts'],
          cache: false,
          ...options,
        },
      )
      return {
        chains: events.flatMap(event =>
          event.kind === 'run-start' ? [event.chains] : [],
        ),
        notes: events.flatMap(event =>
          event.kind === 'note' ? [event.message] : [],
        ),
        context: fake.context!.parallelUnits,
        ran: result.parallelUnits,
      }
    }

    await expect(runFlag(true, { parallelUnits: true })).resolves.toStrictEqual(
      { chains: [[0, 1]], context: true, notes: [], ran: true },
    )
    await expect(runFlag(true, {})).resolves.toStrictEqual({
      chains: [[0, 0]],
      context: false,
      ran: false,
      notes: [],
    })
    useRunConfig({ parallelUnits: true })
    await expect(runFlag(undefined, {})).resolves.toStrictEqual({
      notes: [
        'fake as configured has no parallel units, so each test file runs for one mutant at a time, as a run without --parallel-units does.',
      ],
      chains: [[0, 0]],
      context: false,
      ran: false,
    })
    await expect(
      runFlag(true, { parallelUnits: false }),
    ).resolves.toStrictEqual({
      chains: [[0, 0]],
      context: false,
      ran: false,
      notes: [],
    })
  })

  it('lets the options win over the configuration', async () => {
    let [add] = ids['src/math.ts']!
    useRunConfig({ concurrency: 5, threshold: 10, fast: true })
    let { result, fake } = await run(
      {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            id: 'math',
          },
        ],
      },
      { mutantIds: [add!], concurrency: 2, threshold: 80, fast: false },
    )

    expect(fake.context!.concurrency).toBe(2)
    expect(result.threshold).toBe(80)
    expect(result.mode).toBe('isolated')
    expect(result.files.map(file => file.file)).toStrictEqual(['src/math.ts'])
    expect(result.results).toMatchObject([
      { isolatedBecause: null, status: 'Survived', path: 'isolated' },
    ])
  })

  it.each([
    ['of --report', { reports: ['./mootant.config.json'] }, {}],
    ['of run.report', {}, { report: 'mootant.config.json' }],
  ])(
    'rejects before the tests start when a report file %s is the configuration file',
    async (_, options, settings) => {
      vi.mocked(loadConfig).mockResolvedValue({
        file: path.join(root, 'mootant.config.json'),
        config: { run: settings },
        directory: root,
      })
      let onProgress = vi.fn<() => void>()

      await expect(
        run({ tests: [] }, { ...options, onProgress }),
      ).rejects.toThrow(
        `The report ${path.join(root, 'mootant.config.json')} would replace the configuration file; give it another path.`,
      )
      expect(onProgress).not.toHaveBeenCalled()
    },
  )

  it('lists the skipped candidates of a run that writes an HTML report', async () => {
    let [add] = ids['src/math.ts']!
    let tests = [
      {
        file: path.join(root, 'test/math.test.ts'),
        covers: [add!],
        id: 'math',
      },
    ]
    useRunConfig({ report: 'out/mootant.html' })
    let configured = await run({ tests })
    let picked = await run({ tests }, { mutantIds: [add!] })
    let asked = await run(
      { tests },
      { reports: ['mootant.html'], mutantIds: [add!] },
    )
    let other = await run({ tests }, { reports: ['mootant.json'] })
    let shown = await run({ tests }, { skipped: true, reports: [] })

    /**
     * Lists what the skipped candidates of `src/math.ts` would write.
     *
     * @param result - Result of a run.
     * @returns Replacements of the skipped candidates.
     */
    function math(result: Awaited<ReturnType<typeof runMutants>>): string[] {
      return result.files
        .find(file => file.file === 'src/math.ts')!
        .skipped.map(entry => entry.replacement)
    }

    expect(configured.result.reports).toStrictEqual([
      { file: path.join(root, 'out/mootant.html'), format: 'html' },
    ])
    expect(picked.result.reports).toStrictEqual([])
    expect(asked.result.reports).toStrictEqual([
      { file: path.join(root, 'mootant.html'), format: 'html' },
    ])
    expect(other.result.reports).toStrictEqual([
      { file: path.join(root, 'mootant.json'), format: 'json' },
    ])
    expect(shown.result.reports).toStrictEqual([])
    expect(math(configured.result)).toStrictEqual(['0'])
    expect(math(asked.result)).toStrictEqual(['0'])
    expect(math(shown.result)).toStrictEqual(['0'])
    expect(math(other.result)).toStrictEqual([])
    expect(
      shown.result.results.map(verdict => [verdict.mutant.id, verdict.status]),
    ).toStrictEqual(
      other.result.results.map(verdict => [verdict.mutant.id, verdict.status]),
    )
  })

  it('lists the skip of a plugin mutator under the rule of its plugin in a run that writes an HTML report', async () => {
    let [add] = ids['src/math.ts']!
    vi.mocked(loadConfig).mockResolvedValue({
      config: {
        plugins: {
          acme: {
            mutators: {
              swap: {
                create: context => ({
                  BinaryExpression: node => [
                    {
                      skip: {
                        reason: 'it adds the same numbers',
                        rule: 'same-sum',
                      },
                      text: `${context.sourceCode.getText(node.right)} + ${context.sourceCode.getText(node.left)}`,
                      node,
                    },
                  ],
                }),
                meta: { description: 'Swaps the operands of a sum.' },
              },
            },
            skipRules: {
              'same-sum': { category: 'equivalent', heuristic: false },
            },
            version: '2.0.1',
          },
        },
        mutators: { 'acme/swap': 'on' },
      },
      file: path.join(root, 'mootant.config.js'),
      directory: root,
    })
    let { result } = await run(
      {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            id: 'math',
          },
        ],
      },
      { reports: ['mootant.html'] },
    )

    expect(result.plugins).toStrictEqual({ acme: '2.0.1' })
    expect(
      result.files
        .find(file => file.file === 'src/math.ts')!
        .skipped.filter(entry => entry.mutator === 'acme/swap')
        .map(entry => [entry.rule, entry.category, entry.heuristic]),
    ).toStrictEqual([['acme/same-sum', 'equivalent', false]])
  })

  it('fails without paths and on unknown mutant ids', async () => {
    vi.mocked(loadConfig).mockResolvedValue(null)

    await expect(
      runMutants({ builtIns: {}, paths: [], cwd: root }),
    ).rejects.toThrow('mootant run needs paths, such as "mootant run src".')
    await expect(
      runMutants({
        mutantIds: ['zzzzzzzzzzzz'],
        paths: ['src'],
        builtIns: {},
        cwd: root,
      }),
    ).rejects.toThrow('Unknown mutant id "zzzzzzzzzzzz".')
  })

  it('runs only the mutants on lines changed since a revision', async () => {
    let [add] = ids['src/math.ts']!
    let [ratio] = ids['src/flag.ts']!
    vi.mocked(readChangedLines).mockResolvedValue({
      files: new Map([[path.join(root, 'src/math.ts'), new Set([2])]]),
      base: 'abc123',
    })
    let file = path.join(root, 'test/math.test.ts')
    let world: FakeWorld = {
      tests: [
        {
          kills: { [add!]: 'expected 3 to be -1' },
          covers: [add!, ratio!],
          id: 'math',
          file,
        },
      ],
      files: [{ file }],
    }

    let { result } = await run(world, { since: 'main' })

    expect(readChangedLines).toHaveBeenCalledExactlyOnceWith(root, 'main')
    expect(result.since).toStrictEqual({ base: 'abc123', ref: 'main' })
    expect(
      result.results.map(verdict => [verdict.mutant.id, verdict.status]),
    ).toStrictEqual([[add, 'Killed']])
    expect(result.files.map(listed => listed.file)).toStrictEqual([
      'src/math.ts',
    ])
    expect(result.listedIds).toContain(ratio)
    await expect(
      run(world, { mutantIds: [ratio!], since: 'main' }),
    ).rejects.toThrow(
      `Mutant "${ratio}" is not on a line changed since main; drop --since to run it.`,
    )
    let { result: pinned } = await run(world, {
      mutantIds: [add!],
      since: 'main',
    })
    expect(pinned.results.map(verdict => verdict.mutant.id)).toStrictEqual([
      add,
    ])
    await expect(
      run(world, { mutantIds: ['zzzzzzzzzzzz'], since: 'main' }),
    ).rejects.toThrow('Unknown mutant id "zzzzzzzzzzzz".')
  })

  it('runs the mutants that skipped changes on changed lines are left to, as list lists them', async () => {
    let access = path.join(root, 'src/access.ts')
    await writeFile(
      access,
      [
        'export function open(user: { isAdmin: boolean }, door: { open(): void }): void {',
        '  if (user.isAdmin) {',
        '    door.open()',
        '  }',
        '}',
        '',
      ].join('\n'),
    )
    vi.mocked(readChangedLines).mockResolvedValue({
      files: new Map([[access, new Set([3])]]),
      base: 'abc123',
    })
    vi.mocked(loadConfig).mockResolvedValue(null)
    try {
      let listed = await listMutants({
        paths: ['src'],
        since: 'main',
        cwd: root,
      })
      let owners = listed.files.flatMap(file =>
        file.mutants.map(mutant => mutant.id),
      )
      let file = path.join(root, 'test/access.test.ts')
      let world: FakeWorld = {
        tests: [{ covers: owners, id: 'access', kills: {}, file }],
        files: [{ file }],
      }

      let { result } = await run(world, { since: 'main' })
      let { result: shown } = await run(world, {
        skipped: true,
        since: 'main',
      })
      let { result: pinned } = await run(world, {
        mutantIds: [owners[1]!],
        since: 'main',
      })

      expect(
        listed.files.flatMap(entry =>
          entry.mutants.map(mutant => [mutant.mutator, mutant.replacement]),
        ),
      ).toStrictEqual([
        ['condition', 'true'],
        ['condition', 'false'],
      ])
      expect(
        result.results.map(verdict => [verdict.mutant.id, verdict.status]),
      ).toStrictEqual(owners.map(id => [id, 'Survived']))
      expect(
        result.files.map(entry => [entry.file, entry.skipped]),
      ).toStrictEqual([['src/access.ts', []]])
      expect(
        shown.files.map(entry => [
          entry.file,
          entry.skipped.map(skip => skip.replacement),
        ]),
      ).toStrictEqual([['src/access.ts', [';']]])
      expect(
        shown.results.map(verdict => [verdict.mutant.id, verdict.status]),
      ).toStrictEqual(owners.map(id => [id, 'Survived']))
      expect(pinned.results.map(verdict => verdict.mutant.id)).toStrictEqual([
        owners[1],
      ])
    } finally {
      await rm(access)
    }
  })

  it.each([
    { mode: 'isolated', fast: false },
    { mode: 'fast', fast: true },
  ] as const)(
    'does not start the test runner when no changed line has a mutant ($mode)',
    async ({ mode, fast }) => {
      vi.mocked(readChangedLines).mockResolvedValue({
        files: new Map([[path.join(root, 'src/flag.ts'), new Set([2])]]),
        base: 'abc123',
      })
      useRunConfig({ threshold: 50 })

      let { result, fake } = await run(
        { tests: [], files: [] },
        { since: 'main', fast },
      )

      expect(fake.context).toBeNull()
      expect(result).toMatchObject({
        timing: {
          batch: fast ? 0 : null,
          typecheck: null,
          isolated: 0,
          dryRun: 0,
        },
        since: { base: 'abc123', ref: 'main' },
        unrepeatable: fast ? [] : null,
        runnerVersion: null,
        runner: 'fake',
        threshold: 50,
        cache: false,
        results: [],
        tests: [],
        runs: {},
        mode,
      })
      expect(
        result.files.map(listed => [listed.file, listed.mutants]),
      ).toStrictEqual([['src/flag.ts', []]])
      expect(result.listedIds).toStrictEqual(
        expect.arrayContaining(Object.values(ids).flat()),
      )
    },
  )

  it('tells the same hash of the configuration as a list of its mutants', async () => {
    let [add] = ids['src/math.ts']!
    let tests = [
      {
        file: path.join(root, 'test/math.test.ts'),
        covers: [add!],
        id: 'math',
      },
    ]
    vi.mocked(loadConfig).mockResolvedValue({
      config: {
        mutators: { 'number-literal': ['on', { caseTests: true }] },
        run: { threshold: 50, cache: false },
        settings: { timeouts: true },
      },
      file: path.join(root, 'mootant.config.js'),
      directory: root,
    })
    let listed = await listMutants({ paths: ['src/math.ts'], cwd: root })
    let strict = await listMutants({
      preset: 'strict',
      paths: ['src'],
      cwd: root,
    })

    let full = await run({ tests })
    let fast = await run({ tests }, { fast: true })
    let stopped = await run({ tests }, { list: true })
    let other = await run({ tests }, { preset: 'strict' })

    expect(full.result.configHash).toBe(listed.configHash)
    expect(fast.result.configHash).toBe(listed.configHash)
    expect(stopped.result.configHash).toBe(listed.configHash)
    expect(other.result.configHash).toBe(strict.configHash)
    expect(strict.configHash).not.toBe(listed.configHash)
  })

  it.each([
    { given: 'every mutant', options: () => ({}), filtered: false },
    {
      options: () => ({ mutantIds: [] }),
      given: 'an empty list of ids',
      filtered: false,
    },
    {
      options: () => ({ since: 'main' }),
      given: 'changed lines',
      filtered: false,
    },
    {
      options: () => ({ list: true }),
      given: 'a list of files',
      filtered: false,
    },
    {
      options: ([id]: string[]) => ({ mutantIds: [id!] }),
      given: 'one id',
      filtered: true,
    },
    {
      options: (all: string[]) => ({ mutantIds: all.slice(0, 2) }),
      given: 'several ids',
      filtered: true,
    },
    {
      options: ([id]: string[]) => ({ mutantIds: [id!.slice(0, 6)] }),
      given: 'a unique prefix of an id',
      filtered: true,
    },
    {
      options: (all: string[]) => ({ mutantIds: all }),
      given: 'the id of every mutant',
      filtered: true,
    },
    {
      options: ([id]: string[]) => ({ mutantIds: [id!], since: 'main' }),
      given: 'an id on changed lines',
      filtered: true,
    },
    {
      options: ([id]: string[]) => ({ mutantIds: [id!], fast: true }),
      given: 'an id in fast mode',
      filtered: true,
    },
    {
      options: ([id]: string[]) => ({ mutantIds: [id!], list: true }),
      given: 'a list of files with an id',
      filtered: true,
    },
  ])(
    'tells whether ids limited a run of $given ($filtered)',
    async ({ filtered, options }) => {
      vi.mocked(readChangedLines).mockResolvedValue({
        files: new Map([[path.join(root, 'src/math.ts'), new Set([2])]]),
        base: 'abc123',
      })
      vi.mocked(loadConfig).mockResolvedValue(null)
      let listed = await listMutants({ paths: ['src'], cwd: root })
      let all = listed.files.flatMap(file =>
        file.mutants.map(mutant => mutant.id),
      )
      let [add] = ids['src/math.ts']!
      let order = [add!, ...all.filter(id => id !== add)]

      let { result } = await run({ tests: [] }, options(order))

      expect(result.filteredById).toBe(filtered)
    },
  )

  it.each<{
    options: Partial<Parameters<typeof runMutants>[0]>
    incremental: boolean
    settings: RunConfig
    given: string
  }>([
    {
      given: 'the defaults',
      incremental: false,
      settings: {},
      options: {},
    },
    {
      options: { incremental: true },
      given: 'the option',
      incremental: true,
      settings: {},
    },
    {
      settings: { incremental: true },
      given: 'the setting',
      incremental: true,
      options: {},
    },
    {
      given: 'the option that turns the setting off',
      settings: { incremental: true },
      options: { incremental: false },
      incremental: false,
    },
    {
      given: 'the setting with the cache off',
      settings: { incremental: true },
      options: { cache: false },
      incremental: false,
    },
    {
      options: { incremental: true, fast: true },
      given: 'the option in fast mode',
      incremental: true,
      settings: {},
    },
    {
      options: { incremental: true, list: true },
      given: 'the option and a list of files',
      incremental: true,
      settings: {},
    },
    {
      given: 'the setting and a list of files with the cache off',
      options: { cache: false, list: true },
      settings: { incremental: true },
      incremental: false,
    },
  ])(
    'tells whether a run was incremental with $given ($incremental)',
    async ({ incremental, settings, options }) => {
      useRunConfig(settings)

      let { result } = await run({ tests: [] }, options)

      expect(result.incremental).toBe(incremental)
    },
  )

  it('stops once the files are listed when only a list is asked for, with their skipped candidates and no mutants, the files a run leaves out included', async () => {
    let [add] = ids['src/math.ts']!
    let tests = [
      {
        file: path.join(root, 'test/math.test.ts'),
        covers: [add!],
        id: 'math',
      },
    ]
    let full = await run({ tests }, { skipped: true })
    let { result, fake } = await run({ tests }, { skipped: true, list: true })

    expect(fake.context).toBeNull()
    expect(result).toMatchObject({
      timing: { typecheck: null, batch: null, isolated: 0, dryRun: 0 },
      runnerVersion: null,
      unrepeatable: null,
      runner: 'fake',
      cache: false,
      results: [],
      since: null,
      plugins: {},
      tests: [],
      runs: {},
    })
    expect(result.files[0]).toMatchObject({
      file: 'src/card.astro',
      mutants: [],
    })
    expect(result.files.slice(1)).toStrictEqual(
      full.result.files.map(file => ({ ...file, mutants: [] })),
    )
    expect(result.listedIds).toStrictEqual(full.result.listedIds)
  })

  it('reports unrepeatable tests before the batch phases', async () => {
    let [ratio, two] = ids['src/flag.ts']!
    let events: RunEvent[] = []
    let file = path.join(root, 'test/flag.test.ts')
    let { result } = await run(
      {
        tests: [
          { covers: [ratio!, two!], dry: 'flaky', id: 'flaky', file },
          { covers: [ratio!], id: 'steady', file },
        ],
        output: [
          { text: 'log\n', file },
          { text: 'warning\n', file: null },
        ],
      },
      {
        onProgress: event => {
          events.push(event)
        },
        paths: ['src/flag.ts'],
        concurrency: 2,
        fast: true,
      },
    )

    expect(
      events.map(event =>
        event.kind === 'dry-end' ? { ...event, duration: 0 } : event,
      ),
    ).toStrictEqual([
      { kind: 'mutants', ignored: 3, total: 6, files: 1 },
      { kind: 'dry-start', files: 1 },
      { file: 'test/flag.test.ts', kind: 'output', text: 'log\n' },
      { text: 'warning\n', kind: 'output', file: null },
      { kind: 'unit-end', duration: null, unit: null },
      { kind: 'dry-end', duration: 0, tests: 2 },
      {
        message:
          '1 test is not repeatable; the 2 mutants it reaches run isolated.',
        kind: 'note',
      },
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      {
        kind: 'run-start',
        run: 'isolated',
        chains: [0, 0],
        costs: [2, 2],
        confirming: 0,
        survivors: 0,
        retrying: 0,
        workers: 2,
        mutants: 2,
        round: 1,
        units: 2,
      },
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 0, error: 0 },
      { kind: 'unit-end', duration: 2, unit: 0 },
      { kind: 'verdicts', survived: 2, timeout: 0, killed: 0, error: 0 },
      { kind: 'unit-end', duration: 2, unit: 1 },
    ])
    expect(result.unrepeatable).toStrictEqual(['flaky'])
    expect(result.diagnostics).toStrictEqual([
      {
        message:
          '"flaky" gave different results in two runs without mutants; the mutants it reaches run isolated.',
        code: 'unrepeatable-test',
        file: 'test/flag.test.ts',
        severity: 'warning',
        column: null,
        line: null,
      },
    ])
  })

  it('runs the mutants of a file that fails only when repeated isolated', async () => {
    let [ratio, two] = ids['src/flag.ts']!
    let file = path.join(root, 'test/flag.test.ts')
    let { result } = await run(
      {
        tests: [
          { covers: [ratio!], id: 'sets', file },
          { dry: 'repeated', covers: [two!], id: 'counts', file },
        ],
      },
      { paths: ['src/flag.ts'], fast: true },
    )

    expect(result.unrepeatable).toStrictEqual(['counts', 'sets'])
    expect(result.runs).toMatchObject({ dry: 2 })
    expect(
      result.diagnostics.map(diagnostic => diagnostic.message),
    ).toStrictEqual([
      '"sets" is in a test file that fails when each test runs twice and passes when each runs once; the mutants it reaches run isolated.',
      '"counts" is in a test file that fails when each test runs twice and passes when each runs once; the mutants it reaches run isolated.',
    ])
    expect(
      result.results
        .filter(({ mutant }) => [ratio, two].includes(mutant.id))
        .map(mutantResult => mutantResult.isolatedBecause),
    ).toStrictEqual(['unrepeatable', 'unrepeatable'])
  })

  it('warns in fast mode about test files with concurrent tests', async () => {
    let [ratio] = ids['src/flag.ts']!
    let file = path.join(root, 'test/flag.test.ts')
    let world = {
      tests: [{ covers: [ratio!], id: 'one', file }],
      files: [{ concurrent: true, file }],
    }
    let fast = await run(world, { paths: ['src/flag.ts'], fast: true })
    let isolated = await run(world, { paths: ['src/flag.ts'] })

    expect(fast.result.diagnostics).toStrictEqual([
      {
        message:
          'test/flag.test.ts has concurrent tests, which fast mode runs one at a time in the dry run and in batch runs; coverage and verdicts that depend on concurrency may be wrong, so run without --fast to keep them concurrent.',
        code: 'config-overridden',
        file: 'test/flag.test.ts',
        severity: 'warning',
        column: null,
        line: null,
      },
    ])
    expect(isolated.result.diagnostics).toStrictEqual([])
  })

  it('counts unrepeatable tests and their one mutant', async () => {
    let [ratio] = ids['src/flag.ts']!
    let notes: string[] = []
    let file = path.join(root, 'test/flag.test.ts')
    await run(
      {
        tests: [
          { covers: [ratio!], dry: 'flaky', id: 'one', file },
          { covers: [ratio!], dry: 'flaky', id: 'two', file },
        ],
      },
      {
        onProgress: event => {
          if (event.kind === 'note') {
            notes.push(event.message)
          }
        },
        paths: ['src/flag.ts'],
        fast: true,
      },
    )

    expect(notes).toContain(
      '2 tests are not repeatable; the 1 mutant they reach runs isolated.',
    )
  })

  it('gives the mutants of files that cannot be switched an error', async () => {
    vi.mocked(createSwitchedFiles).mockReturnValueOnce({
      diagnostics: [
        {
          message: 'Cannot host the mutants of src/math.ts.',
          code: 'instrument-error',
          file: 'src/math.ts',
          severity: 'error',
          column: null,
          line: null,
        },
      ],
      switched: [],
    })

    let { result, fake } = await run({ tests: [] }, { paths: ['src/math.ts'] })

    expect(fake.calls.dry).toStrictEqual([])
    expect(result.runs).toStrictEqual({})
    expect(result.results).toMatchObject([
      { message: 'Cannot host the mutants of src/math.ts.', status: 'Error' },
    ])
  })

  it('checks switched components with the compiler of their framework', async () => {
    await run({ tests: [] }, { paths: ['ui'] })
    await run({ tests: [] }, { paths: ['view'] })
    await run({ tests: [] }, { paths: ['src/math.ts'] })

    expect(
      vi
        .mocked(createSwitchedFiles)
        .mock.calls.map(([files, compilers]) => [
          files.map(file => file.file),
          typeof compilers?.svelte?.compile,
          typeof compilers?.vue?.compile,
        ]),
    ).toStrictEqual([
      [['ui/badge.svelte'], 'function', 'undefined'],
      [['view/badge.vue'], 'undefined', 'function'],
      [['src/math.ts'], 'undefined', 'undefined'],
    ])
  })

  it('gives the mutants of files loaded with another text an error', async () => {
    let [add] = ids['src/math.ts']!
    let { result } = await run(
      {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            id: 'math',
          },
        ],
        mismatched: [path.join(root, 'src/math.ts')],
      },
      { paths: ['src/math.ts'] },
    )

    expect(result.results).toMatchObject([{ status: 'Error', path: null }])
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual(
      ['instrument-error'],
    )
  })

  it('removes the work directory when the adapter does not start', async () => {
    let workDirectory = ''
    useRunConfig({
      runner: {
        start: context => {
          ;({ workDirectory } = context)
          return Promise.reject(new Error('Vitest is missing.'))
        },
        name: 'broken',
        batch: true,
      },
    })

    await expect(
      runMutants({ paths: ['src'], builtIns: {}, cwd: root }),
    ).rejects.toThrow('Vitest is missing.')
    await expect(stat(workDirectory)).rejects.toThrow('ENOENT')
  })

  it.each([
    { close: () => Promise.resolve(), ending: 'resolves', fast: false },
    { close: () => Promise.resolve(), ending: 'resolves', fast: true },
    {
      close: () => Promise.reject(new Error('The pool is gone.')),
      ending: 'rejects',
      fast: false,
    },
    {
      close: () => {
        throw new Error('The pool is gone.')
      },
      ending: 'throws',
      fast: false,
    },
  ])(
    'rejects a session of an adapter with batch mode whose runBatch is no function before the dry run and closes it once when its close $ending (fast: $fast)',
    async ({ close, fast }) => {
      let workDirectory = ''
      let session = {
        listTestFiles: vi.fn<() => Promise<string[]>>(),
        close: vi.fn<() => Promise<void>>(close),
        runIsolated: vi.fn(),
        dryRun: vi.fn(),
        runBatch: null,
      }
      useRunConfig({
        runner: {
          start: (context: AdapterContext) => {
            ;({ workDirectory } = context)
            return Promise.resolve(session)
          },
          name: 'acme',
          batch: true,
        } as never,
      })

      await expect(
        runMutants({ paths: ['src'], builtIns: {}, cwd: root, fast }),
      ).rejects.toThrow(
        'The test runner adapter "acme" is invalid: "batch" is true, so its session must have a "runBatch" function.',
      )
      expect(session.listTestFiles).not.toHaveBeenCalled()
      expect(session.dryRun).not.toHaveBeenCalled()
      expect(session.close).toHaveBeenCalledExactlyOnceWith()
      await expect(stat(workDirectory)).rejects.toThrow('ENOENT')
    },
  )

  it('runs fast mode isolated and calls no runBatch when the session of an adapter without batch mode still has one', async () => {
    let [add] = ids['src/math.ts']!
    let fake = createFakeAdapter({
      tests: [
        {
          file: path.join(root, 'test/math.test.ts'),
          kills: { [add!]: 'expected 3 to be -1' },
          covers: [add!],
          id: 'math',
        },
      ],
      batch: false,
    })
    let runBatch = vi.fn(() =>
      Promise.reject(new Error('The acme adapter has no batch mode.')),
    )
    useRunConfig({
      runner: {
        start: async context =>
          Object.assign(await fake.adapter.start(context), { runBatch }),
        name: 'acme',
        batch: false,
      },
    })

    let result = await runMutants({
      paths: ['src/math.ts'],
      builtIns: {},
      fast: true,
      cwd: root,
    })

    expect(result.mode).toBe('isolated')
    expect(result.results).toMatchObject([{ status: 'Killed' }])
    expect(runBatch).not.toHaveBeenCalled()
  })

  describe('with a signal', () => {
    /**
     * Builds a project whose test kills the mutant of `src/math.ts`.
     *
     * @param fields - Changes to the simulated project.
     * @returns Simulated project.
     */
    function createWorld(fields: Partial<FakeWorld> = {}): FakeWorld {
      let [add] = ids['src/math.ts']!
      return {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            kills: { [add!]: 'expected 3 to be -1' },
            covers: [add!],
            id: 'math',
          },
        ],
        ...fields,
      }
    }

    it('gives the adapter the signal and decides the run as without one', async () => {
      let controller = new AbortController()
      let plain = await run(createWorld())
      let signalled = await run(createWorld(), { signal: controller.signal })

      expect(signalled.fake.context!.signal).toBe(controller.signal)
      expect(plain.fake.context!.signal!.aborted).toBe(false)
      expect(signalled.result.results.map(entry => entry.status)).toStrictEqual(
        plain.result.results.map(entry => entry.status),
      )
    })

    it('starts no test runner once the signal aborts while the mutants are listed', async () => {
      let { controller, error, fake } = await interrupt(
        () => createWorld(),
        aborting => ({
          onProgress: () => {
            aborting.abort()
          },
        }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(fake.context).toBeNull()
    })

    it('drops a dry run that ends after the signal, closes the session and removes the work directory', async () => {
      let { controller, error, fake } = await interrupt(aborting =>
        createWorld({
          onDry: result => {
            aborting.abort()
            return result
          },
        }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(fake.calls.dry).toHaveLength(1)
      expect(fake.calls.isolated).toStrictEqual([])
      expect(fake.closed).toBe(1)
      await expect(stat(fake.context!.workDirectory)).rejects.toThrow('ENOENT')
    })

    it('rejects with the reason of the signal when the interrupted run fails', async () => {
      let { controller, error } = await interrupt(aborting =>
        createWorld({
          onDry: () => {
            aborting.abort()
            throw new Error('The worker is gone.')
          },
        }),
      )

      expect(error).toBe(controller.signal.reason)
    })

    it('rejects with the error of the close when the session of the interrupted run fails to close', async () => {
      let closeError = new Error('The pool is gone.')
      let { error, fake } = await interrupt(aborting =>
        createWorld({
          onDry: result => {
            aborting.abort()
            return result
          },
          closeError,
        }),
      )

      expect(error).toBe(closeError)
      expect(fake.closed).toBe(1)
    })

    it.each(['dry-end', 'run-start'])(
      'rejects with the reason of the signal when the adapter frees what the getter of runBatch needs at a signal that comes with %s',
      async kind => {
        let reason = new Error('Interrupted.')
        let controller = new AbortController()
        let fake = createFakeAdapter(createWorld())
        useRunConfig({
          runner: {
            start: async (context: AdapterContext) => {
              let session = await fake.adapter.start(context)
              context.signal!.addEventListener('abort', () => {
                Object.defineProperty(session, 'runBatch', {
                  get: () => {
                    throw new Error('The pool is gone.')
                  },
                })
              })
              return session
            },
            name: 'fake',
            batch: true,
          } as never,
        })

        await expect(
          runMutants({
            onProgress: event => {
              if (event.kind === kind) {
                controller.abort(reason)
              }
            },
            signal: controller.signal,
            paths: ['src'],
            builtIns: {},
            fast: true,
            cwd: root,
          }),
        ).rejects.toBe(reason)
        expect(fake.calls.dry).toHaveLength(1)
        expect(fake.calls.batch).toStrictEqual([])
        expect(fake.closed).toBe(1)
      },
    )

    it('runs no later batch run once the signal aborts during one in fast mode', async () => {
      let { controller, error, fake } = await interrupt(
        aborting =>
          createWorld({
            onBatch: result => {
              aborting.abort()
              return result
            },
          }),
        () => ({ fast: true }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(fake.calls.batch).toHaveLength(1)
      expect(fake.calls.isolated).toStrictEqual([])
      expect(fake.closed).toBe(1)
    })

    it.each([{ batch: false }, { batch: true }])(
      'asks nothing of a session without runBatch that starts after the signal and closes it (batch: $batch)',
      async ({ batch }) => {
        let reason = new Error('Interrupted.')
        let controller = new AbortController()
        let workDirectory = ''
        let session = {
          close: vi.fn<() => Promise<void>>(() => Promise.resolve()),
          listTestFiles: vi.fn<() => Promise<string[]>>(),
          runIsolated: vi.fn(),
          dryRun: vi.fn(),
        }
        useRunConfig({
          runner: {
            start: (context: AdapterContext) => {
              ;({ workDirectory } = context)
              controller.abort(reason)
              return Promise.resolve(session)
            },
            name: 'late',
            batch,
          } as never,
        })

        await expect(
          runMutants({
            signal: controller.signal,
            paths: ['src'],
            builtIns: {},
            cwd: root,
          }),
        ).rejects.toBe(reason)
        expect(session.listTestFiles).not.toHaveBeenCalled()
        expect(session.close).toHaveBeenCalledExactlyOnceWith()
        await expect(stat(workDirectory)).rejects.toThrow('ENOENT')
      },
    )
  })

  describe('with the cache', () => {
    /**
     * Builds a project whose test kills the mutant of `src/math.ts` and covers
     * two mutants of `src/flag.ts`, with an adapter that supports the cache.
     *
     * @param fields - Changes to the simulated project.
     * @returns Simulated project.
     */
    function createWorld(fields: Partial<FakeWorld> = {}): FakeWorld {
      let [add] = ids['src/math.ts']!
      let [ratio, two] = ids['src/flag.ts']!
      return {
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            kills: { [add!]: 'expected 3 to be -1' },
            covers: [add!, ratio!, two!],
            id: 'math',
          },
        ],
        cacheInputs: { settings: null, files: [] },
        ...fields,
      }
    }

    /**
     * Finds the cache file of the project.
     *
     * @returns Absolute path of the cache file.
     */
    function cacheFile(): string {
      return getCachePath(root)
    }

    /**
     * Finds the saved dry run of the project.
     *
     * @returns Absolute path of the file.
     */
    function snapshotFile(): string {
      return getDrySnapshotPath(root)
    }

    /**
     * Runs the project and collects the notes of the run.
     *
     * @param world - Simulated project.
     * @returns Result of the run, the fake adapter and the notes.
     */
    async function runNoted(
      world: FakeWorld,
    ): Promise<Awaited<ReturnType<typeof run>> & { notes: string[] }> {
      let notes: string[] = []
      let ran = await run(world, {
        onProgress: event => {
          if (event.kind === 'note') {
            notes.push(event.message)
          }
        },
      })
      return { ...ran, notes }
    }

    /**
     * Summarizes the verdicts of a run.
     *
     * @param ran - A run.
     * @param ran.result - Result of the run.
     * @returns Id, status, cause and whether it was cached, of each mutant.
     */
    function summarize(ran: Awaited<ReturnType<typeof run>>): unknown[] {
      return ran.result.results.map(entry => [
        entry.mutant.id,
        entry.status,
        entry.cause,
        entry.cached,
      ])
    }

    /**
     * Summarizes the verdict of one mutant of a run.
     *
     * @param ran - A run.
     * @param ran.result - Result of the run.
     * @param id - Id of the mutant.
     * @returns Status, cause and whether it was cached.
     */
    function summarizeOne(
      ran: Awaited<ReturnType<typeof run>>,
      id: string,
    ): unknown[] {
      let entry = ran.result.results.find(found => found.mutant.id === id)!
      return [entry.status, entry.cause, entry.cached]
    }

    /**
     * Writes a file with a modification time before the next run.
     *
     * @param file - Absolute path.
     * @param text - Content.
     */
    async function writeBefore(file: string, text: string): Promise<void> {
      let past = new Date(Date.now() - 10_000)
      await writeFile(file, text)
      await utimes(file, past, past)
    }

    /**
     * Makes every test pass in the isolated runs after the first, as a test
     * that failed by chance in the first run would.
     *
     * @param result - What an isolated run reported.
     * @param _plan - Plan of the run.
     * @param call - Number of the isolated run, from 1.
     * @returns The result, with the tests passing after the first run.
     */
    function passAfterFirst(
      result: IsolatedResult,
      _plan: IsolatedPlan,
      call: number,
    ): IsolatedResult {
      return call === 1 ? result : (
          {
            units: result.units.map(unit => ({
              ...unit,
              tests: unit.tests.map(test => ({
                ...test,
                failed: false,
                message: null,
              })),
            })),
          }
        )
    }

    afterEach(async () => {
      await rm(path.join(root, 'node_modules'), {
        recursive: true,
        force: true,
      })
    })

    it('reuses the verdicts of an unchanged project', async () => {
      let events: RunEvent[] = []
      let first = await run(createWorld())
      await rm(snapshotFile())
      let second = await run(createWorld(), {
        onProgress: event => {
          events.push(event)
        },
      })

      expect(first.result.cache).toBe(true)
      expect(first.result.results.some(entry => entry.cached)).toBe(false)
      expect(second.fake.calls.isolated).toStrictEqual([])
      expect(second.result.runs).toStrictEqual({ dry: 1 })
      expect(
        second.result.results.map(entry => [entry.status, entry.cached]),
      ).toStrictEqual(
        first.result.results.map(entry => [
          entry.status,
          entry.status !== 'Ignored' && entry.status !== 'NoCoverage',
        ]),
      )
      expect(events).toContainEqual({
        message: 'Reused cached verdicts for 3 of 4 mutants.',
        kind: 'note',
      })
    })

    it('replays the dry run of an unchanged project without the test runner, with the verdicts of a warm run', async () => {
      let events: RunEvent[] = []
      await run(createWorld())
      let replayed = await run(createWorld(), {
        onProgress: event => {
          events.push(event)
        },
      })
      await rm(snapshotFile())
      let warm = await run(createWorld())

      expect(replayed.fake.context).toBeNull()
      expect(replayed.result.runs).toStrictEqual({})
      expect(warm.result.runs).toStrictEqual({ dry: 1 })
      expect(replayed.result.results).toStrictEqual(warm.result.results)
      expect(replayed.result.tests).toStrictEqual(warm.result.tests)
      expect(replayed.result.diagnostics).toStrictEqual(warm.result.diagnostics)
      expect(replayed.result.cache).toBe(true)
      expect(events.map(event => event.kind)).toStrictEqual([
        'mutants',
        'note',
        'note',
        'verdicts',
      ])
      expect(events.filter(event => event.kind === 'note')).toStrictEqual([
        {
          message:
            'Reused the dry run of an earlier run, as nothing it depended on changed, so the test runner did not start.',
          kind: 'note',
        },
        {
          message: 'Reused cached verdicts for 3 of 4 mutants.',
          kind: 'note',
        },
      ])
    })

    it('starts the test runner in every run while it looks for test files outside the project, and reuses the verdicts', async () => {
      let outside = {
        cacheInputs: {
          searched: [path.dirname(root)],
          settings: null,
          files: [],
        },
      }
      let inside = {
        cacheInputs: { searched: [root], settings: null, files: [] },
      }
      await run(createWorld(outside))
      let second = await run(createWorld(outside))
      let third = await run(createWorld(inside))
      let replayed = await run(createWorld(inside))

      expect(second.result.runs).toStrictEqual({ dry: 1 })
      expect(third.result.runs).toStrictEqual({ dry: 1 })
      expect(replayed.result.runs).toStrictEqual({})
    })

    it.each(['mootant.html', 'mootant.json', 'mootant.sarif'])(
      'replays the dry run once the command wrote its report %s into the project',
      async name => {
        let file = path.join(root, name)
        try {
          await run(createWorld(), { reports: [name] })
          await writeFile(file, '{}')
          let replayed = await run(createWorld(), { reports: [name] })

          expect(replayed.fake.context).toBeNull()
          expect(replayed.result.runs).toStrictEqual({})
        } finally {
          await rm(file, { force: true })
        }
      },
    )

    it('starts the test runner, with a note why, once anything the saved dry run depended on changed', async () => {
      let test = path.join(root, 'test/math.test.ts')
      let added = path.join(root, 'added.txt')
      /**
       * Runs the project and tells what became of the saved dry run.
       *
       * @returns Whether the test runner started, and the notes but the count
       *   of cached verdicts.
       */
      async function getMiss(): Promise<[boolean, string[]]> {
        let { notes, fake } = await runNoted(createWorld())
        return [
          fake.context !== null,
          notes.filter(note => !note.startsWith('Reused cached')),
        ]
      }
      /**
       * Builds the note of a missed replay.
       *
       * @param reason - What changed.
       * @returns The note.
       */
      function missed(reason: string): string {
        return `Did not reuse the dry run of an earlier run, as ${reason}.`
      }
      await mkdir(path.dirname(test), { recursive: true })
      await writeBefore(test, 'test')
      try {
        await run(createWorld())
        await writeBefore(test, 'changed')

        await expect(getMiss()).resolves.toStrictEqual([
          true,
          [missed('test/math.test.ts changed')],
        ])

        await writeFile(added, 'a file anywhere in the project')

        await expect(getMiss()).resolves.toStrictEqual([
          true,
          [missed('a file of the project was added, removed or changed')],
        ])

        /* Cspell:disable-next-line */
        vi.stubEnv('MOOTANT_REPLAY_VARIABLE', 'set')

        await expect(getMiss()).resolves.toStrictEqual([
          true,
          [missed('an environment variable changed')],
        ])

        useRunConfig({ hitLimit: { floor: 1000, factor: 10 } })

        await expect(getMiss()).resolves.toStrictEqual([
          true,
          [
            missed(
              'the settings, the versions or the working directory changed',
            ),
          ],
        ])
        vi.stubEnv('SHLVL', '99')

        await expect(getMiss()).resolves.toStrictEqual([
          false,
          [
            'Reused the dry run of an earlier run, as nothing it depended on changed, so the test runner did not start.',
          ],
        ])

        vi.stubEnv('GITHUB_RUN_ID', 'other')

        await expect(getMiss()).resolves.toStrictEqual([
          true,
          [missed('an environment variable changed')],
        ])
      } finally {
        /* Cspell:disable-next-line */
        vi.unstubAllEnvs()
        await rm(path.dirname(test), { recursive: true, force: true })
        await rm(added, { force: true })
      }
    })

    it.each([
      { change: 'sets', outside: false },
      { change: 'removes', outside: true },
      { change: 'overwrites', outside: true, left: 'any' },
    ])(
      'starts the test runner once a variable that the configuration $change as it loads has another value',
      async ({ outside, left }) => {
        /**
         * Runs the project in a process of its own, as far as the variable
         * goes: it has the value only before the configuration loads or only
         * after.
         *
         * @param suite - Value of the variable.
         * @returns Whether the test runner started.
         */
        async function runSuite(suite: string): Promise<boolean> {
          vi.stubEnv('MOOTANT_SUITE', outside ? suite : undefined)
          vi.mocked(loadConfig).mockImplementationOnce(() => {
            vi.stubEnv('MOOTANT_SUITE', outside ? left : suite)
            return Promise.resolve(null)
          })
          try {
            let { fake } = await run(
              createWorld({
                onDry: result => {
                  vi.stubEnv('NODE_ENV', 'set by the test runner')
                  return result
                },
              }),
            )
            return fake.context !== null
          } finally {
            /* Cspell:disable-next-line */
            vi.unstubAllEnvs()
          }
        }

        await expect(runSuite('strict')).resolves.toBe(true)
        await expect(runSuite('strict')).resolves.toBe(false)
        await expect(runSuite('quick')).resolves.toBe(true)
        await expect(runSuite('quick')).resolves.toBe(false)
      },
    )

    it('falls back to the test runner when the saved dry run cannot be replayed', async () => {
      await run(createWorld())
      let snapshot = JSON.parse(
        await readFile(snapshotFile(), 'utf8'),
      ) as DrySnapshot
      await writeFile(
        snapshotFile(),
        JSON.stringify({ ...snapshot, phase: { dry: {} } }),
      )
      let { result, notes, fake } = await runNoted(createWorld())

      expect(fake.context).not.toBeNull()
      expect(result.runs).toStrictEqual({ dry: 1 })
      expect(notes[0]).toMatch(
        /^Did not reuse the dry run of an earlier run, as it could not be replayed \(.+\)\.$/u,
      )
    })

    describe('once the signal aborts', () => {
      /**
       * Builds a project that takes three isolated runs: `math` kills the
       * mutant of `src/math.ts`, `flag` loops with one mutant of `src/flag.ts`,
       * and the other one survives four test files.
       *
       * @param fields - Changes to the simulated project.
       * @returns Simulated project.
       */
      function createRounds(fields: Partial<FakeWorld> = {}): FakeWorld {
        let [add] = ids['src/math.ts']!
        let [ratio, two] = ids['src/flag.ts']!
        return createWorld({
          tests: [
            {
              file: path.join(root, 'test/math.test.ts'),
              kills: { [add!]: 'expected 3 to be -1' },
              covers: [add!, ratio!],
              id: 'math',
            },
            {
              file: path.join(root, 'test/flag.test.ts'),
              covers: [ratio!, two!],
              loops: [two!],
              id: 'flag',
            },
            ...['third', 'fourth'].map(id => ({
              file: path.join(root, `test/${id}.test.ts`),
              covers: [ratio!],
              id,
            })),
          ],
          ...fields,
        })
      }

      /**
       * Interrupts the project during one of its isolated runs, as its units
       * end.
       *
       * @param call - Number of the isolated run, from 1.
       * @param changes - What differs from the project and a plain run.
       * @param changes.options - Options of the run.
       * @param changes.fields - Changes to the simulated project.
       * @returns The controller, the fake adapter and the rejection.
       */
      function interruptRound(
        call: number,
        changes: {
          options?: Partial<Parameters<typeof runMutants>[0]>
          fields?: Partial<FakeWorld>
        } = {},
      ): ReturnType<typeof interrupt> {
        return interrupt(
          aborting =>
            createRounds({
              onIsolated: (result, _plan, current) => {
                if (current === call) {
                  aborting.abort()
                }
                return result
              },
              ...changes.fields,
            }),
          () => changes.options ?? {},
        )
      }

      /**
       * Reads the evidence in the cache file.
       *
       * @returns Path and status of each entry, sorted, or null without a file.
       */
      async function readEntries(): Promise<string[] | null> {
        if (!existsSync(cacheFile())) {
          return null
        }
        let { entries } = JSON.parse(
          await readFile(cacheFile(), 'utf8'),
        ) as RunCacheFile
        return Object.values(entries)
          .map(entry => `${entry.path} ${entry.status}`)
          .toSorted()
      }

      /**
       * Lists the verdicts of a run without what tells where they came from.
       *
       * @param ran - A run.
       * @returns Id, status, cause, test and test file of each mutant.
       */
      function listVerdicts(ran: Awaited<ReturnType<typeof run>>): unknown[] {
        return ran.result.results.map(entry => [
          entry.mutant.id,
          entry.status,
          entry.cause,
          entry.killedBy,
          entry.killedIn,
        ])
      }

      afterEach(() => {
        vi.mocked(saveRunCache).mockClear()
        vi.mocked(saveDrySnapshot).mockClear()
      })

      it('saves the verdicts of the runs that ended, and the next run tests only the rest', async () => {
        let { controller, error, fake } = await interruptRound(3)

        expect(error).toBe(controller.signal.reason)
        expect(fake.calls.isolated).toHaveLength(3)
        await expect(readEntries()).resolves.toStrictEqual([
          'isolated Killed',
          'isolated Survived',
          'isolated Survived',
          'isolated Timeout',
        ])

        let second = await run(createRounds())
        let fresh = await run(createRounds(), { cache: false })
        let [add] = ids['src/math.ts']!
        let [ratio, two] = ids['src/flag.ts']!

        expect(summarizeOne(second, add!)).toStrictEqual([
          'Killed',
          'assertion',
          true,
        ])
        expect(summarizeOne(second, ratio!)).toStrictEqual([
          'Survived',
          null,
          false,
        ])
        expect(
          second.fake.calls.isolated.map(plan =>
            plan.units.map(unit => unit.mutant),
          ),
        ).toStrictEqual([[ratio], [ratio]])
        expect(summarizeOne(second, two!)).toStrictEqual([
          'Timeout',
          'hit-limit',
          true,
        ])
        expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
      })

      it.each([
        { saved: null, call: 1 },
        { saved: ['isolated Survived'], call: 2 },
      ])(
        'saves no kill and no timeout that waits for its confirmation in run $call, and the next run decides them',
        async ({ saved, call }) => {
          await interruptRound(call)

          await expect(readEntries()).resolves.toStrictEqual(saved)

          let second = await run(createRounds())
          let fresh = await run(createRounds(), { cache: false })

          expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
          expect(
            second.result.results
              .filter(entry => entry.cached)
              .map(entry => entry.status),
          ).toStrictEqual([])
        },
      )

      it.each([
        {
          saved: ['isolated Killed', 'isolated Survived', 'isolated Survived'],
          reused: ['Killed'],
          call: 2,
        },
        { saved: ['isolated Survived'], reused: [], call: 1 },
      ])(
        'saves the units that ended in the interrupted run $call, but no kill and no timeout that waits for its confirmation',
        async ({ reused, saved, call }) => {
          let [, two] = ids['src/flag.ts']!
          let { controller, error, fake } = await interrupt(aborting =>
            createRounds({
              onUnitFacts: async current => {
                if (current === call) {
                  await waitForSignals()
                  aborting.abort()
                }
              },
              finishes: (mutant, current) => current === 1 || mutant !== two,
            }),
          )

          expect(error).toBe(controller.signal.reason)
          expect(fake.calls.isolated).toHaveLength(call)
          await expect(readEntries()).resolves.toStrictEqual(saved)

          let second = await run(createRounds())
          let fresh = await run(createRounds(), { cache: false })

          expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
          expect(
            second.result.results
              .filter(entry => entry.cached)
              .map(entry => entry.status),
          ).toStrictEqual(reused)
        },
      )

      it('saves last, once the session closed and the work directory is gone', async () => {
        let closed = 0
        let left: string[] = []
        let world = createRounds()
        let fake = createFakeAdapter(world)
        let controller = new AbortController()
        let reason = new Error('Interrupted.')
        world.onIsolated = (result, _plan, call) => {
          if (call === 2) {
            controller.abort(reason)
          }
          return result
        }
        vi.mocked(loadConfig).mockResolvedValue(null)
        vi.mocked(saveRunCache).mockImplementationOnce(() => {
          ;({ closed } = fake)
          left = [fake.context!.workDirectory].filter(file => existsSync(file))
          return Promise.resolve(null)
        })

        await expect(
          runMutants({
            builtIns: createBuiltIns('fake', fake.adapter),
            signal: controller.signal,
            paths: ['src'],
            cwd: root,
          }),
        ).rejects.toBe(reason)
        expect(vi.mocked(saveRunCache).mock.calls).toHaveLength(1)
        expect(closed).toBe(1)
        expect(left).toStrictEqual([])
      })

      it.each([
        { during: 'the second batch run', isolated: 0, batch: 2 },
        { during: 'an isolated run', isolated: 1, batch: 2 },
      ])(
        'saves the evidence of the batch runs that ended before $during of fast mode',
        async ({ isolated, batch }) => {
          let { controller, error, fake } = await interrupt(
            aborting =>
              createRounds({
                onBatch: (result, _plan, call) => {
                  if (isolated === 0 && call === batch) {
                    aborting.abort()
                  }
                  return result
                },
                onIsolated: result => {
                  aborting.abort()
                  return result
                },
              }),
            () => ({ fast: true }),
          )

          expect(error).toBe(controller.signal.reason)
          expect(fake.calls.batch).toHaveLength(batch)
          expect(fake.calls.isolated).toHaveLength(isolated)
          await expect(readEntries()).resolves.toStrictEqual([
            'batch Killed',
            ...Array.from(
              { length: isolated === 0 ? 1 : 4 },
              () => 'batch Survived',
            ),
          ])

          let second = await run(createRounds(), { fast: true })
          let fresh = await run(createRounds(), { cache: false, fast: true })
          let [add] = ids['src/math.ts']!

          expect(summarizeOne(second, add!)).toStrictEqual([
            'Killed',
            'assertion',
            true,
          ])
          expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
        },
      )

      it.each([
        { saved: ['batch Killed'], left: 'flag', call: 1 },
        {
          saved: [
            'batch Killed',
            'batch Survived',
            'batch Survived',
            'batch Survived',
          ],
          left: 'fourth',
          call: 2,
        },
      ])(
        'saves the units that ended in the interrupted batch run $call of fast mode, and the next run tests the rest',
        async ({ saved, left, call }) => {
          let { controller, error, fake } = await interrupt(
            aborting =>
              createRounds({
                onBatchFacts: async current => {
                  if (current === call) {
                    await waitForSignals()
                    aborting.abort()
                  }
                },
                finishesBatch: (file, current) =>
                  current < call || path.basename(file) !== `${left}.test.ts`,
              }),
            () => ({ fast: true }),
          )

          expect(error).toBe(controller.signal.reason)
          expect(fake.calls.batch).toHaveLength(call)
          await expect(readEntries()).resolves.toStrictEqual(saved)

          let second = await run(createRounds(), { fast: true })
          let fresh = await run(createRounds(), { cache: false, fast: true })

          expect(
            second.result.results
              .filter(entry => entry.cached)
              .map(entry => entry.status),
          ).toStrictEqual(['Killed'])
          expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
        },
      )

      it('takes no batch kill of an interrupted run while an earlier test of the mutant is not decided', async () => {
        let [ratio] = ids['src/flag.ts']!
        /**
         * Builds a project whose mutant survives its first test and is killed
         * by the two others.
         *
         * @param fields - Changes to the simulated project.
         * @returns Simulated project.
         */
        function createKills(fields: Partial<FakeWorld> = {}): FakeWorld {
          return createWorld({
            tests: ['first', 'second', 'third'].map((id, index) => ({
              ...(index > 0 && { kills: { [ratio!]: `${id} fails` } }),
              file: path.join(root, `test/${id}.test.ts`),
              covers: [ratio!],
              id,
            })),
            ...fields,
          })
        }
        await interrupt(
          aborting =>
            createKills({
              onBatchFacts: async call => {
                if (call === 2) {
                  await waitForSignals()
                  aborting.abort()
                }
              },
              finishesBatch: (file, call) =>
                call === 1 || path.basename(file) === 'third.test.ts',
            }),
          () => ({ fast: true }),
        )

        await expect(readEntries()).resolves.toStrictEqual([
          'batch Killed',
          'batch Survived',
        ])

        let second = await run(createKills(), { fast: true })
        let fresh = await run(createKills(), { cache: false, fast: true })

        expect(summarizeOne(second, ratio!)).toStrictEqual([
          'Killed',
          'assertion',
          false,
        ])
        expect(listVerdicts(second)).toStrictEqual(listVerdicts(fresh))
      })

      it.each(['mutants', 'dry-start', 'dry-end'] as const)(
        'leaves the saved verdicts as they were when the signal comes with %s',
        async kind => {
          await interruptRound(3)
          let saved = await readFile(cacheFile(), 'utf8')
          vi.mocked(saveRunCache).mockClear()
          let { controller, error } = await interrupt(
            () => createRounds(),
            aborting => ({
              onProgress: event => {
                if (event.kind === kind) {
                  aborting.abort()
                }
              },
            }),
          )

          expect(error).toBe(controller.signal.reason)
          expect(saveRunCache).not.toHaveBeenCalled()
          await expect(readFile(cacheFile(), 'utf8')).resolves.toBe(saved)
        },
      )

      it('saves nothing after error diagnostics', async () => {
        let { controller, error } = await interruptRound(3, {
          fields: {
            diagnostics: [
              {
                code: 'setup-failed' as never,
                message: 'The setup failed.',
                severity: 'error',
                column: null,
                file: null,
                line: null,
              },
            ],
          },
        })

        expect(error).toBe(controller.signal.reason)
        await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
      })

      it('saves nothing when a file every verdict depends on changed during the run', async () => {
        let setup = path.join(root, 'node_modules/setup.js')
        await mkdir(path.dirname(setup), { recursive: true })
        await writeBefore(setup, 'export let setup = 1\n')
        let { controller, error } = await interrupt(aborting =>
          createRounds({
            onIsolated: (result, _plan, call) => {
              if (call === 3) {
                writeFileSync(setup, 'export let setup = 2\n')
                aborting.abort()
              }
              return result
            },
            cacheInputs: { files: [setup], settings: null },
          }),
        )

        expect(error).toBe(controller.signal.reason)
        await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
      })

      it('leaves out the evidence of a test file that depends on a file the interrupted tests left changed', async () => {
        let data = path.join(root, 'node_modules/data.json')
        await mkdir(path.dirname(data), { recursive: true })
        await writeBefore(data, '{}\n')
        let math = path.join(root, 'test/math.test.ts')
        await interrupt(aborting =>
          createRounds({
            onIsolated: (result, _plan, call) => {
              if (call === 3) {
                writeFileSync(data, '{ "half": ')
                aborting.abort()
              }
              return result
            },
            files: [{ dependencies: [math, data], file: math }],
          }),
        )
        let entries = await readEntries()

        expect(entries).toContain('isolated Timeout')
        expect(entries).not.toContain('isolated Killed')
      })

      it('rejects with the reason of the signal and leaves the saved verdicts as they were when the save fails', async () => {
        await interruptRound(2)
        let saved = await readFile(cacheFile(), 'utf8')
        vi.mocked(saveRunCache).mockRejectedValueOnce(
          new Error('The disk is gone.'),
        )
        let { controller, error } = await interruptRound(3)

        expect(error).toBe(controller.signal.reason)
        await expect(readFile(cacheFile(), 'utf8')).resolves.toBe(saved)
      })

      it('rejects with the error of the close and saves nothing when the session fails to close', async () => {
        let closeError = new Error('The pool is gone.')
        let { error } = await interruptRound(3, { fields: { closeError } })

        expect(error).toBe(closeError)
        await expect(readEntries()).resolves.toBeNull()
      })

      it.each([
        { severity: 'error' as const, saved: false },
        { severity: 'warning' as const, saved: true },
      ])(
        'counts the $severity the close tells among those of the run (saved: $saved)',
        async ({ severity, saved }) => {
          let { controller, error } = await interruptRound(3, {
            fields: {
              closeDiagnostics: [
                {
                  message: 'The global teardown failed.',
                  code: 'teardown-failed',
                  column: null,
                  file: null,
                  line: null,
                  severity,
                },
              ],
            },
          })

          expect(error).toBe(controller.signal.reason)
          expect(existsSync(cacheFile())).toBe(saved)
        },
      )

      it('saves nothing when the run fails by itself', async () => {
        await expect(
          run(
            createRounds({
              onIsolated: (result, _plan, call) => {
                if (call === 3) {
                  throw new Error('The worker is gone.')
                }
                return result
              },
            }),
          ),
        ).rejects.toThrow('The worker is gone.')
        expect(saveRunCache).not.toHaveBeenCalled()
      })

      it('saves nothing without the cache', async () => {
        let { controller, error } = await interruptRound(3, {
          options: { cache: false },
        })

        expect(error).toBe(controller.signal.reason)
        expect(saveRunCache).not.toHaveBeenCalled()
        await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
      })

      it('cleans up at once when the signal comes as the verdicts of the whole run are saved, then saves them', async () => {
        let controller = new AbortController()
        let reason = new Error('Interrupted.')
        let { promise, resolve } = Promise.withResolvers<null>()
        let fake = createFakeAdapter(createRounds())
        vi.mocked(loadConfig).mockResolvedValue(null)
        vi.mocked(saveRunCache).mockImplementationOnce(() => {
          controller.abort(reason)
          return promise
        })
        let running = runMutants({
          builtIns: createBuiltIns('fake', fake.adapter),
          signal: controller.signal,
          paths: ['src'],
          cwd: root,
        })
        /**
         * The first save hangs until the work directory is gone.
         */
        await vi.waitFor(() => {
          expect(fake.closed).toBe(1)
          expect(existsSync(fake.context!.workDirectory)).toBe(false)
        })

        expect(vi.mocked(saveRunCache).mock.calls).toHaveLength(1)

        resolve(null)

        await expect(running).rejects.toBe(reason)
        expect(vi.mocked(saveRunCache).mock.calls).toHaveLength(2)
        await expect(readEntries()).resolves.toHaveLength(6)
        expect(saveDrySnapshot).not.toHaveBeenCalled()
      })

      it('saves no dry run when the signal comes once the verdicts of the whole run are saved', async () => {
        let { error } = await interrupt(aborting =>
          createRounds({
            onClose: () => {
              aborting.abort()
            },
          }),
        )

        expect(error).toBeUndefined()
        expect(vi.mocked(saveRunCache).mock.calls).toHaveLength(1)
        expect(saveDrySnapshot).not.toHaveBeenCalled()
      })
    })

    it.each([
      { place: 'after', round: 1, unit: 2 },
      { place: 'before', round: 1, unit: 2 },
      { place: 'after', round: 2, unit: 0 },
    ])(
      'rejects when isolated run $round reports a pass $place the kill of the same unit, closes the session and saves neither verdicts nor the dry run',
      async ({ place, round, unit }) => {
        let fake = createFakeAdapter(
          createWorld({
            onIsolated: (result, _plan, call) => {
              if (call !== round) {
                return result
              }
              let killed = result.units.find(({ tests }) =>
                tests.some(test => test.failed),
              )!
              let passed = {
                ...killed,
                tests: killed.tests.map(test => ({
                  ...test,
                  failed: false,
                  message: null,
                })),
              }
              return {
                units:
                  place === 'after' ?
                    [...result.units, passed]
                  : [passed, ...result.units],
              }
            },
          }),
        )
        vi.mocked(loadConfig).mockResolvedValue(null)

        await expect(
          runMutants({
            builtIns: createBuiltIns('fake', fake.adapter),
            paths: ['src'],
            cwd: root,
          }),
        ).rejects.toThrow(
          `The test runner adapter is invalid: "runIsolated" reported unit ${unit} more than once.`,
        )
        expect(fake.calls.isolated).toHaveLength(round)
        expect(fake.closed).toBe(1)
        await expect(stat(fake.context!.workDirectory)).rejects.toThrow(
          'ENOENT',
        )
        await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
        await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
      },
    )

    it('replays no saved dry run once the signal aborts while the mutants are listed', async () => {
      await run(createWorld())
      let notes: string[] = []
      /**
       * Aborts the run on its first event and keeps its notes.
       *
       * @param event - Event of the run.
       * @param controller - Controller of the signal of the run.
       */
      function abortAndNote(
        event: RunEvent,
        controller: AbortController,
      ): void {
        if (event.kind === 'note') {
          notes.push(event.message)
        }
        controller.abort()
      }
      let { controller, error, fake } = await interrupt(
        () => createWorld(),
        aborting => ({
          onProgress: event => {
            abortAndNote(event, aborting)
          },
        }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(notes).toStrictEqual([])
      expect(fake.context).toBeNull()
    })

    it('starts no test runner once the signal aborts while a saved dry run is checked', async () => {
      await run(createWorld())
      let snapshot = JSON.parse(
        await readFile(snapshotFile(), 'utf8'),
      ) as DrySnapshot
      await writeFile(
        snapshotFile(),
        JSON.stringify({ ...snapshot, phase: { dry: {} } }),
      )
      let notes: string[] = []
      /**
       * Aborts the run on its first note, the one of the missed replay.
       *
       * @param event - Event of the run.
       * @param controller - Controller of the signal of the run.
       */
      function abortOnNote(event: RunEvent, controller: AbortController): void {
        if (event.kind === 'note') {
          notes.push(event.message)
          controller.abort()
        }
      }
      let { controller, error, fake } = await interrupt(
        () => createWorld(),
        aborting => ({
          onProgress: event => {
            abortOnNote(event, aborting)
          },
        }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(notes).toHaveLength(1)
      expect(fake.context).toBeNull()
    })

    it('neither reuses nor saves a dry run with --mutant or --since, in fast mode or without the cache', async () => {
      let [add] = ids['src/math.ts']!
      await run(createWorld(), { mutantIds: [add!] })

      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')

      vi.mocked(readChangedLines).mockResolvedValue({
        files: new Map([[path.join(root, 'src/math.ts'), new Set([2])]]),
        base: 'abc123',
      })
      await run(createWorld(), { since: 'main' })

      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')

      let full = await run(createWorld())
      let saved = await readFile(snapshotFile(), 'utf8')
      let picked = await run(createWorld(), { mutantIds: [add!] })
      let changed = await run(createWorld(), { since: 'main' })
      let fast = await run(createWorld(), { fast: true })
      let off = await run(createWorld(), { cache: false })

      expect(full.fake.context).not.toBeNull()
      expect(picked.fake.context).not.toBeNull()
      expect(changed.fake.context).not.toBeNull()
      expect(fast.fake.context).not.toBeNull()
      expect(off.fake.context).not.toBeNull()
      await expect(readFile(snapshotFile(), 'utf8')).resolves.toBe(saved)
    })

    it('saves no dry run when the session tells something as it closes, and removes the saved one', async () => {
      let warning: Diagnostic = {
        message: 'Global teardown was stopped.',
        code: 'teardown-failed',
        severity: 'warning',
        column: null,
        file: null,
        line: null,
      }
      let loud = createWorld({ closeDiagnostics: [warning] })
      await run(loud)

      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')

      await run(createWorld({ closeDiagnostics: [] }))
      await stat(snapshotFile())
      await rm(cacheFile())
      let again = await run(loud)

      expect(again.fake.context).not.toBeNull()
      expect(again.result.diagnostics).toContainEqual(warning)
      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
    })

    it('saves no dry run when a file of the project appears while mutants run, with a note that names it', async () => {
      let late = path.join(root, 'late.test.ts')
      try {
        let { notes } = await runNoted(
          createWorld({
            onIsolated: (result, _plan, call) => {
              if (call === 1) {
                writeFileSync(late, 'test')
              }
              return result
            },
          }),
        )

        expect(notes).toContain(
          'Did not save the dry run for later runs, as late.test.ts was added during the run.',
        )
        await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
        await expect(run(createWorld())).resolves.toMatchObject({
          result: { runs: { dry: 1 } },
        })
      } finally {
        await rm(late, { force: true })
      }
    })

    it('saves no dry run when a test file has no key, such as one that read a pipe', async () => {
      let pipe = path.join(root, 'pipe')
      let world = createWorld()
      /* Cspell:disable-next-line */
      execFileSync('mkfifo', [pipe])
      try {
        await run({
          ...world,
          tests: [
            ...world.tests,
            {
              file: path.join(root, 'test/pipe.test.ts'),
              covers: [ids['src/flag.ts']![0]!],
              id: 'pipe',
            },
          ],
          files: [
            {
              file: path.join(root, 'test/pipe.test.ts'),
              dependencies: [pipe],
            },
          ],
        })

        await expect(stat(cacheFile())).resolves.toBeDefined()
        await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
      } finally {
        await rm(pipe)
      }
    })

    it('would replay a stale dry run without the hash of the project tree', async () => {
      let [ratio] = ids['src/flag.ts']!
      let killer = path.join(root, 'test/flag.test.ts')
      let base = createWorld()
      let world = {
        ...base,
        tests: [
          ...base.tests,
          {
            kills: { [ratio!]: 'expected 6 to be 7' },
            covers: [ratio!],
            file: killer,
            id: 'flag',
          },
        ],
      }
      /**
       * Gives the verdict of the mutant the new test file kills.
       *
       * @param ran - A run.
       * @returns Status of the mutant.
       */
      function getStatus(ran: Awaited<ReturnType<typeof run>>): string {
        return ran.result.results.find(entry => entry.mutant.id === ratio)!
          .status
      }
      await run(base)
      await mkdir(path.dirname(killer), { recursive: true })
      await writeFile(killer, 'test')
      try {
        let snapshot = JSON.parse(
          await readFile(snapshotFile(), 'utf8'),
        ) as DrySnapshot
        await writeFile(
          snapshotFile(),
          JSON.stringify({
            ...snapshot,
            tree: (await hashProjectTree(root, []))!.hash,
          }),
        )
        let forged = await run(world)
        await writeFile(snapshotFile(), JSON.stringify(snapshot))
        let checked = await run(world)

        expect(forged.fake.context).toBeNull()
        expect(getStatus(forged)).toBe('Survived')
        expect(checked.fake.context).not.toBeNull()
        expect(getStatus(checked)).toBe('Killed')
      } finally {
        await rm(path.dirname(killer), { recursive: true, force: true })
      }
    })

    it('caches a timeout by the hit limit once a unit with the raised limit confirmed it, and replays it', async () => {
      let [add] = ids['src/math.ts']!
      let [ratio, two] = ids['src/flag.ts']!
      let world = createWorld({
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!, ratio!, two!],
            loops: [add!],
            hot: [ratio!],
            id: 'math',
          },
        ],
      })
      let first = await run(world)
      let stored = JSON.parse(
        await readFile(cacheFile(), 'utf8'),
      ) as RunCacheFile
      let replayed = await run(world)

      expect(summarizeOne(first, add!)).toStrictEqual([
        'Timeout',
        'hit-limit',
        false,
      ])
      expect(summarizeOne(first, ratio!)).toStrictEqual([
        'Survived',
        null,
        false,
      ])
      expect(
        Object.values(stored.entries)
          .map(entry => `${entry.status} ${entry.cause} ${entry.path}`)
          .toSorted(),
      ).toStrictEqual([
        'Survived null isolated',
        'Survived null isolated',
        'Timeout hit-limit isolated',
      ])
      expect(replayed.fake.context).toBeNull()
      expect(summarizeOne(replayed, add!)).toStrictEqual([
        'Timeout',
        'hit-limit',
        true,
      ])
      expect(summarizeOne(replayed, ratio!)).toStrictEqual([
        'Survived',
        null,
        true,
      ])
    })

    it('stores no kill that its rerun did not repeat, but the pass of the rerun, which a later run reuses without a warning', async () => {
      let [add] = ids['src/math.ts']!
      let world = createWorld({ onIsolated: passAfterFirst })
      let first = await run(world)
      let stored = JSON.parse(
        await readFile(cacheFile(), 'utf8'),
      ) as RunCacheFile
      let second = await run(world)

      expect(summarizeOne(first, add!)).toStrictEqual(['Survived', null, false])
      expect(first.result.runs).toStrictEqual({ isolated: 2, dry: 1 })
      expect(
        first.result.diagnostics.filter(
          diagnostic => diagnostic.code === 'unconfirmed-kill',
        ),
      ).toStrictEqual([
        {
          message: `The test file test/math.test.ts failed with mutant ${add!} and passed when it ran again, so the failure did not count: "math" expected 3 to be -1`,
          file: 'test/math.test.ts',
          code: 'unconfirmed-kill',
          severity: 'warning',
          column: null,
          line: null,
        },
      ])
      expect(
        Object.values(stored.entries)
          .map(entry => `${entry.status} ${entry.cause} ${entry.path}`)
          .toSorted(),
      ).toStrictEqual([
        'Survived null isolated',
        'Survived null isolated',
        'Survived null isolated',
      ])
      expect(second.fake.calls.isolated).toStrictEqual([])
      expect(summarizeOne(second, add!)).toStrictEqual(['Survived', null, true])
      expect(
        second.result.diagnostics.map(diagnostic => diagnostic.code),
      ).not.toContain('unconfirmed-kill')
    })

    it('gives Error to a mutant the test runner evaluated outside its workers when its rerun did not repeat its kill', async () => {
      let [add] = ids['src/math.ts']!
      let ran = await run(
        createWorld({ onIsolated: passAfterFirst, outside: [add!] }),
      )
      let codes = ran.result.diagnostics.map(diagnostic => diagnostic.code)

      expect(summarizeOne(ran, add!)).toStrictEqual(['Error', null, false])
      expect(codes).toContain('outside-workers')
      expect(codes).toContain('unconfirmed-kill')
    })

    it.each<
      [string, (unit: IsolatedFacts) => IsolatedFacts, (string | null)[]]
    >([
      [
        'crashed',
        unit => ({
          ...unit,
          tests: unit.tests.map(test => ({ ...test, hits: 0 })),
          incomplete: 'crash',
          hits: 0,
        }),
        ['Killed', 'crash'],
      ],
      [
        'hung',
        unit => ({
          ...unit,
          tests: unit.tests.map(test => ({ ...test, hits: 0 })),
          incomplete: 'hang',
          hits: 0,
        }),
        ['Timeout', 'hang'],
      ],
      [
        'ran out of time',
        unit => ({
          ...unit,
          tests: unit.tests.map(test => ({ ...test, timedOut: true, hits: 0 })),
          hits: 0,
        }),
        ['Timeout', 'time-limit'],
      ],
      [
        'decided nothing',
        unit => ({
          ...unit,
          tests: unit.tests.map(test => ({
            ...test,
            reached: false,
            failed: false,
            hits: 0,
          })),
          reached: false,
          hits: 0,
        }),
        ['NoCoverage', null],
      ],
      ['went missing', unit => ({ ...unit, unit: -1 }), ['Error', null]],
      [
        'stopped before its tests reached the mutant',
        unit => ({
          ...unit,
          hookError: 'listen EADDRINUSE: address already in use :::4000',
          reached: false,
          tests: [],
          hits: 0,
        }),
        ['Error', null],
      ],
      [
        'failed to load before anything reached the mutant',
        unit => ({
          ...unit,
          loadError: 'connect ECONNREFUSED 127.0.0.1:5432',
          reached: false,
          tests: [],
          hits: 0,
        }),
        ['Error', null],
      ],
    ])(
      'caches no timeout whose confirmation %s',
      async (_name, change, verdict) => {
        let [add] = ids['src/math.ts']!
        let world = createWorld({
          onIsolated: (result, _plan, call) =>
            call === 1 ? result : (
              {
                units: result.units.map(change).filter(unit => unit.unit >= 0),
              }
            ),
          tests: [
            {
              file: path.join(root, 'test/math.test.ts'),
              covers: [add!],
              loops: [add!],
              id: 'math',
            },
          ],
        })
        let first = await run(world)
        let stored = JSON.parse(
          await readFile(cacheFile(), 'utf8'),
        ) as RunCacheFile
        let second = await run(createWorld({ tests: world.tests }))

        expect(summarizeOne(first, add!)).toStrictEqual([...verdict, false])
        expect(Object.values(stored.entries)).toStrictEqual([])
        expect(second.fake.calls.isolated).not.toStrictEqual([])
        expect(summarizeOne(second, add!)).toStrictEqual([
          'Timeout',
          'hit-limit',
          false,
        ])
      },
    )

    it('reuses a timeout by the hit limit only in a run that switches the same files, either way', async () => {
      let [add] = ids['src/math.ts']!
      let world = createWorld({
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            loops: [add!],
            id: 'math',
          },
        ],
      })
      let picked = { mutantIds: [add!] }
      /**
       * Runs the project and tells whether the unit of the loop ran.
       *
       * @param options - Mutants to pick, every one by default.
       * @returns Whether a unit ran, and the verdict of the loop.
       */
      async function runLoop(
        options: Partial<Parameters<typeof runMutants>[0]> = {},
      ): Promise<unknown[]> {
        let ran = await run(world, options)
        return [ran.fake.calls.isolated.length > 0, ...summarizeOne(ran, add!)]
      }
      let timeout = ['Timeout', 'hit-limit']

      await expect(runLoop(picked)).resolves.toStrictEqual([
        true,
        ...timeout,
        false,
      ])
      await expect(runLoop(picked)).resolves.toStrictEqual([
        false,
        ...timeout,
        true,
      ])
      await expect(runLoop()).resolves.toStrictEqual([true, ...timeout, false])

      await rm(snapshotFile())

      await expect(runLoop()).resolves.toStrictEqual([false, ...timeout, true])
      await expect(runLoop(picked)).resolves.toStrictEqual([
        true,
        ...timeout,
        false,
      ])
    })

    it('starts the test runner for another configuration, concurrency or working directory', async () => {
      /**
       * Makes the run find a configuration file of the root.
       *
       * @param name - Base name of the file in the root.
       */
      function useConfigFile(name: string): void {
        vi.mocked(loadConfig).mockResolvedValue({
          file: path.join(root, name),
          directory: root,
          config: {},
        })
      }
      /**
       * Runs the project and tells whether the test runner started.
       *
       * @param options - Concurrency of the run, if any.
       * @returns Whether the adapter started, and the notes about the dry run.
       */
      async function runStarted(
        options: Partial<Parameters<typeof runMutants>[0]> = {},
      ): Promise<[boolean, string[]]> {
        let notes: string[] = []
        let ran = await run(createWorld(), {
          ...options,
          onProgress: event => {
            if (event.kind === 'note' && event.message.includes('dry run')) {
              notes.push(event.message)
            }
          },
        })
        return [ran.fake.context !== null, notes]
      }
      let changed = [
        'Did not reuse the dry run of an earlier run, as the settings, the versions or the working directory changed.',
      ]
      useConfigFile('mootant.config.js')
      await run(createWorld())
      useConfigFile('mootant.e2e.config.js')

      await expect(runStarted()).resolves.toStrictEqual([true, changed])
      await expect(runStarted({ concurrency: 2 })).resolves.toStrictEqual([
        true,
        changed,
      ])

      let cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'src'))
      try {
        await expect(runStarted({ concurrency: 2 })).resolves.toStrictEqual([
          true,
          changed,
        ])
      } finally {
        cwd.mockRestore()
      }
    })

    it('starts the test runner for other settings of the adapter, and not for equal ones', async () => {
      /**
       * Runs the project with an adapter that tells settings.
       *
       * @param settings - Settings of the adapter.
       * @returns Whether the test runner started.
       */
      async function runWith(settings: unknown): Promise<boolean> {
        let { fake } = await run(createWorld({ settings }))
        return fake.context !== null
      }

      await expect(runWith({ files: ['a', 'b'] })).resolves.toBe(true)
      await expect(runWith({ files: ['a', 'b'] })).resolves.toBe(false)
      await expect(runWith({ files: ['b', 'a'] })).resolves.toBe(true)
      await expect(runWith({ files: ['b', 'a'] })).resolves.toBe(false)
      await expect(runWith({ files: ['a', 'b'] })).resolves.toBe(true)
    })

    it('saves the settings of the adapter and of its session only as hashes', async () => {
      let secret = { env: { TOKEN: 'secret-value' } }
      let world = createWorld({
        cacheInputs: { settings: secret, files: [] },
        settings: secret,
      })
      await run(world)
      let saved = [
        await readFile(snapshotFile(), 'utf8'),
        await readFile(cacheFile(), 'utf8'),
      ]
      let { fake } = await run(world)

      expect(saved.join('\n')).not.toContain('secret-value')
      expect(fake.context).toBeNull()
    })

    it('saves no dry run when the settings of the adapter changed while it ran', async () => {
      let world = createWorld({
        onIsolated: result => {
          world.settings = { port: 2 }
          return result
        },
        settings: { port: 1 },
      })
      await run(createWorld({ settings: { port: 2 } }))
      await rm(cacheFile())
      await run(world)

      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')

      let { fake } = await run(createWorld({ settings: { port: 1 } }))

      expect(fake.context).not.toBeNull()
      expect(fake.calls.isolated).toStrictEqual([])
    })

    it('saves no dry run when the adapter started with other settings than it told at first, even once they are back', async () => {
      let quick = { files: ['quick'] }
      let world = createWorld({ settings: quick })
      await run(createWorld({ settings: { files: ['all'] } }))
      await run(world, {
        onProgress: event => {
          if (event.kind === 'note' && event.message.includes('dry run')) {
            world.settings = { files: ['strict'] }
          } else if (event.kind === 'dry-end') {
            world.settings = quick
          }
        },
      })

      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
    })

    it('asks for the settings in the same step as it starts the adapter', async () => {
      let { adapter } = createFakeAdapter(createWorld())
      let { start } = adapter
      let steps: boolean[] = []
      let told = false
      adapter.getSessionSettings = () => {
        told = true
        queueMicrotask(() => {
          told = false
        })
        return {}
      }
      adapter.start = context => {
        steps.push(told)
        return start(context)
      }
      await run(createWorld(), { builtIns: createBuiltIns('fake', adapter) })

      expect(steps).toStrictEqual([true])
    })

    it('counts cache inputs that the object of a session does not own, as the getters of a class', async () => {
      let files = [
        { file: path.join(root, 'test/math.test.ts'), environment: ['SUITE'] },
      ]
      /**
       * Runs the project with an adapter that has no `getSessionSettings`.
       *
       * @param suite - Hash of the value of `SUITE`.
       * @returns Whether a mutant ran.
       */
      async function runSuite(suite: string): Promise<boolean> {
        let given = {
          environment: { '': { SUITE: suite } },
          settings: null,
          files: [],
        }
        let { fake } = await run(
          createWorld({
            cacheInputs: Object.create(given) as CacheInputs,
            settings: null,
            files,
          }),
        )
        return fake.calls.isolated.length > 0
      }

      await expect(runSuite('strict')).resolves.toBe(true)
      await expect(runSuite('strict')).resolves.toBe(false)
      await expect(runSuite('quick')).resolves.toBe(true)
    })

    it.each<[string, unknown]>([
      ['has no getSessionSettings', null],
      ['tells a promise', Promise.resolve({ files: ['a'] })],
      ['tells a function', { setup: () => 1, files: ['a'] }],
      ['nests the undefined of one that cannot tell', { inner: undefined }],
      ['nests the null of one that cannot tell', { inner: null }],
      [
        'gives an item of an array through a getter',
        Object.defineProperty([], 0, { enumerable: true, get: () => 'a' }),
      ],
    ])(
      'starts an adapter that %s in every run, reuses its verdicts and saves no dry run',
      async (_name, settings) => {
        let first = await runNoted(createWorld({ settings }))
        let second = await runNoted(createWorld({ settings }))

        expect(first.fake.context).not.toBeNull()
        expect(first.notes).toStrictEqual([])
        expect(second.fake.context).not.toBeNull()
        expect(second.fake.calls.isolated).toStrictEqual([])
        expect(second.result.runs).toStrictEqual({ dry: 1 })
        expect(second.notes).toStrictEqual([
          'Reused cached verdicts for 3 of 4 mutants.',
        ])
        await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
      },
    )

    it('counts the time it takes to save the dry run in the last phase', async () => {
      let actual = await vi.importActual<{
        saveDrySnapshot: typeof saveDrySnapshot
      }>('../../core/cache/save-dry-snapshot')
      vi.mocked(saveDrySnapshot).mockImplementationOnce(async input => {
        await new Promise(resolve => {
          setTimeout(resolve, 50)
        })
        return actual.saveDrySnapshot(input)
      })
      let { result } = await run(createWorld())
      let { timing } = result

      expect(timing.isolated).toBeGreaterThanOrEqual(49)
      /**
       * The phases leave out the moment between two readings of the clock,
       * which a busy machine stretches, so the sum may be up to 5 ms off.
       */
      expect(timing.total).toBeCloseTo(
        timing.startup +
          timing.dryRun +
          timing.isolated +
          (timing.typecheck ?? 0),
        -1,
      )
      await expect(stat(snapshotFile())).resolves.toBeDefined()
    })

    it('saves the dry run while its work directory lies in the project', async () => {
      let temporary = path.join(root, '.tmp')
      await mkdir(temporary)
      vi.stubEnv('TMPDIR', temporary)
      try {
        await run(createWorld())

        await expect(stat(snapshotFile())).resolves.toBeDefined()
      } finally {
        /* Cspell:disable-next-line */
        vi.unstubAllEnvs()
        await rm(temporary, { recursive: true, force: true })
      }
    })

    it('reuses no timeout in fast mode', async () => {
      let [add] = ids['src/math.ts']!
      let world = createWorld({
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [add!],
            loops: [add!],
            id: 'math',
          },
        ],
      })
      await run(world)
      let fast = await run(world, { incremental: true, fast: true })
      let fresh = await run(world, { cache: false, fast: true })

      expect(fast.fake.calls.isolated).not.toStrictEqual([])
      expect(summarize(fast)).toStrictEqual(summarize(fresh))
      expect(fast.result.diagnostics).toStrictEqual(fresh.result.diagnostics)
    })

    it('keeps the verdicts of runs with parallel units apart from the others', async () => {
      let world = createWorld({ parallelUnits: true })
      await run(world, { parallelUnits: true })
      let parallel = await run(world, { parallelUnits: true })
      let serial = await run(world)
      let unable = await run(createWorld(), { parallelUnits: true })

      expect(parallel.fake.calls.isolated).toStrictEqual([])
      expect(serial.fake.calls.isolated).not.toStrictEqual([])
      expect(serial.result.results.some(entry => entry.cached)).toBe(false)
      expect(unable.fake.calls.isolated).toStrictEqual([])
    })

    it('reuses verdicts through a change outside their region only in incremental runs', async () => {
      let flag = path.join(root, 'src/flag.ts')
      let math = path.join(root, 'src/math.ts')
      let flagText = await readFile(flag, 'utf8')
      let mathText = await readFile(math, 'utf8')
      let [add] = ids['src/math.ts']!
      let [ratio, two] = ids['src/flag.ts']!
      /**
       * Lists the mutants a run ran isolated.
       *
       * @param outcome - Run and its simulated adapter.
       * @returns Ids of the mutants.
       */
      function ran(outcome: Awaited<ReturnType<typeof run>>): Set<string> {
        return new Set(
          outcome.fake.calls.isolated
            .flatMap(call => call.units)
            .map(unit => unit.mutant),
        )
      }
      /**
       * Builds the warning about the mutants whose cached evidence only their
       * region matched.
       *
       * @param message - Sentences of the warning.
       * @returns Diagnostic of the run with that message.
       */
      function warning(message: string): Diagnostic {
        return {
          code: 'incremental-reuse',
          severity: 'warning',
          column: null,
          file: null,
          line: null,
          message,
        }
      }
      try {
        await run(createWorld())
        await writeFile(flag, `${flagText}export let other = 5\n`)
        let incremental = await run(createWorld(), { incremental: true })
        let exact = await run(createWorld())
        await writeFile(flag, flagText.replace('2 * 3', '2 * 3, spare = 1'))
        let inside = await run(createWorld(), { incremental: true })
        await writeFile(math, `${mathText}export let unused = 1\n`)
        let single = await run(createWorld(), { incremental: true })

        expect(ran(incremental)).toStrictEqual(new Set())
        expect(incremental.result.diagnostics).toContainEqual(
          warning(
            '2 mutants have cached evidence that only their region matched, which a change elsewhere may have made stale; run with --no-incremental to check them.',
          ),
        )
        expect(ran(exact)).toStrictEqual(new Set([ratio, two]))
        expect(ran(inside)).toStrictEqual(new Set([ratio, two]))
        expect(
          inside.result.results.find(entry => entry.mutant.id === add)?.cached,
        ).toBe(true)
        expect(
          [exact, inside].flatMap(outcome =>
            outcome.result.diagnostics.filter(
              diagnostic => diagnostic.code === 'incremental-reuse',
            ),
          ),
        ).toStrictEqual([])
        expect(single.result.diagnostics).toContainEqual(
          warning(
            '1 mutant has cached evidence that only its region matched, which a change elsewhere may have made stale; run with --no-incremental to check it.',
          ),
        )
      } finally {
        await writeFile(flag, flagText)
        await writeFile(math, mathText)
      }
    })

    it('names a single reused verdict', async () => {
      let events: RunEvent[] = []
      let world = createWorld({
        tests: [
          {
            file: path.join(root, 'test/math.test.ts'),
            covers: [ids['src/math.ts']![0]!],
            id: 'math',
          },
        ],
      })
      await run(world, { paths: ['src/math.ts'] })
      await run(world, {
        onProgress: event => {
          events.push(event)
        },
        paths: ['src/math.ts'],
      })

      expect(events).toContainEqual({
        message: 'Reused a cached verdict for 1 of 1 mutants.',
        kind: 'note',
      })
    })

    it('neither reads nor saves verdicts when it is off', async () => {
      await run(createWorld(), { cache: false })

      await expect(stat(cacheFile())).rejects.toThrow('ENOENT')

      useRunConfig({ cache: false })
      await run(createWorld())

      await expect(stat(cacheFile())).rejects.toThrow('ENOENT')

      useRunConfig({ cache: false })
      let { result } = await run(createWorld(), { cache: true })

      expect(result.cache).toBe(true)
      await expect(stat(cacheFile())).resolves.toBeDefined()
    })

    it('is off for an adapter without cache support', async () => {
      let { result } = await run(createWorld({ cacheInputs: undefined }))

      expect(result.cache).toBe(false)
      expect(result.diagnostics.map(entry => entry.code)).not.toContain(
        'cache-skipped',
      )
      await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
    })

    it('is off, with a warning that names the file, when a file every verdict depends on was modified at or after the start of the run', async () => {
      let config = path.join(root, 'fake.config.ts')
      let world = createWorld({
        cacheInputs: { files: [config], settings: null },
      })
      let past = new Date(Date.now() - 10_000_000)
      let future = new Date(Date.now() + 10_000_000)
      await writeFile(config, 'config')
      await utimes(config, past, past)
      try {
        await run(world)
        let saved = await readFile(cacheFile(), 'utf8')
        await utimes(config, future, future)
        let { result } = await run(world)

        expect(result.cache).toBe(false)
        expect(result.results.some(entry => entry.cached)).toBe(false)
        expect(result.diagnostics).toContainEqual({
          message:
            'Verdicts were neither reused nor cached because fake.config.ts has a modification time at or after the start of the run, so it may have changed while the run went on.',
          code: 'cache-skipped',
          severity: 'warning',
          column: null,
          file: null,
          line: null,
        })
        await expect(readFile(cacheFile(), 'utf8')).resolves.toBe(saved)
      } finally {
        await rm(config)
      }
    })

    it('saves nothing from a run with error diagnostics', async () => {
      let skipped = expect.objectContaining({
        message:
          'Verdicts were not cached because the run had errors; the next run will run these mutants again.',
        code: 'cache-skipped',
        severity: 'warning',
      }) as unknown
      let bad = path.join(root, 'src/bad.ts')
      await writeFile(bad, 'let = ;\n')
      try {
        let { result } = await run(createWorld())

        expect(result.diagnostics).toContainEqual(skipped)
        await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
        await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
      } finally {
        await rm(bad)
      }
      let { result } = await run(
        createWorld({
          diagnostics: [
            {
              code: 'instrumentation-break',
              message: 'Broken.',
              severity: 'error',
              column: null,
              file: null,
              line: null,
            },
          ],
        }),
      )

      expect(result.diagnostics).toContainEqual(skipped)
      await expect(stat(cacheFile())).rejects.toThrow('ENOENT')
      await expect(stat(snapshotFile())).rejects.toThrow('ENOENT')
    })

    it('warns when the cache cannot be saved', async () => {
      await mkdir(path.join(cacheFile(), 'inside'), { recursive: true })
      let { result } = await run(createWorld())

      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          message: expect.stringMatching(
            /^The cache could not be saved to node_modules\/\.cache\/mootant\/run-v\d+\.json \(.+\); the next run will not reuse the verdicts of this one\.$/u,
          ) as unknown,
          code: 'cache-write-failed',
          severity: 'warning',
        }),
      )
    })

    it('reuses batch kills in fast mode', async () => {
      await run(createWorld(), { fast: true })
      let { result, fake } = await run(createWorld(), { fast: true })

      expect(fake.calls.batch).toStrictEqual([])
      expect(fake.calls.isolated).toStrictEqual([])
      expect(
        result.results.find(entry => entry.status === 'Killed'),
      ).toMatchObject({ path: 'batch', cached: true })
    })

    it('reuses a batch kill in fast mode after another covering test became the cheapest', async () => {
      let [add] = ids['src/math.ts']!
      let [ratio, two] = ids['src/flag.ts']!

      /**
       * Builds the project with a second test file that reaches the killed
       * mutant without killing it.
       *
       * @param killer - Dry duration of the test that kills the mutant.
       * @param other - Dry duration of the other test.
       * @returns The project.
       */
      function createTimedWorld(killer: number, other: number): FakeWorld {
        return createWorld({
          tests: [
            {
              file: path.join(root, 'test/math.test.ts'),
              kills: { [add!]: 'expected 3 to be -1' },
              covers: [add!, ratio!, two!],
              duration: killer,
              id: 'math',
            },
            {
              file: path.join(root, 'test/other.test.ts'),
              duration: other,
              covers: [add!],
              id: 'other',
            },
          ],
        })
      }
      await run(createTimedWorld(1, 2), { fast: true })
      let { result, fake } = await run(createTimedWorld(2, 1), { fast: true })

      expect(fake.calls.batch).toStrictEqual([])
      expect(
        result.results.find(entry => entry.mutant.id === add),
      ).toMatchObject({ killedBy: 'math', path: 'batch', cached: true })
    })
  })

  describe('with the type check', () => {
    /**
     * Ids of the mutants of `typed/label.ts`, a file of the program of the
     * `tsconfig.json` of the project.
     */
    let labelIds: string[] = []

    /**
     * Builds a project whose test covers every mutant of `typed/label.ts` and
     * kills none, with an adapter that supports the cache.
     *
     * @returns Simulated project.
     */
    function createWorld(): FakeWorld {
      return {
        tests: [
          {
            file: path.join(root, 'test/label.test.ts'),
            covers: labelIds,
            id: 'label',
          },
        ],
        cacheInputs: { settings: null, files: [] },
      }
    }

    /**
     * Summarizes the verdicts of a run.
     *
     * @param result - Result of the run.
     * @returns Replacement, status and message of each mutant, and whether its
     *   verdict was cached.
     */
    function summarize(
      result: Awaited<ReturnType<typeof runMutants>>,
    ): string[] {
      return result.results.map(entry =>
        [
          entry.mutant.replacement,
          entry.status,
          entry.message,
          entry.cached && 'cached',
        ]
          .filter(Boolean)
          .join(' '),
      )
    }

    /**
     * Declaration of the type of the name `typed/label.ts` takes, in
     * `typed/name.d.ts`: a name that may be undefined.
     */
    let nameType = 'type Name = string | undefined\n'

    /**
     * Verdicts of the mutants of `typed/label.ts` once its types are checked:
     * dropping `?? ''` returns `string | undefined`, and `name.trim()` reads a
     * method of a name that may be undefined.
     */
    let checkedVerdicts = [
      "'' Survived",
      "name?.trim() CompileError TS2322: Type 'string | undefined' is not assignable to type 'string'.",
      'name Survived',
      "name.trim() CompileError TS18048: 'name' is possibly 'undefined'.",
      "'mootant' Survived",
    ]

    beforeAll(async () => {
      await mkdir(path.join(root, 'typed'))
      await writeFile(
        path.join(root, 'typed/label.ts'),
        "export function label(name: Name): string {\n  return name?.trim() ?? ''\n}\n",
      )
      await writeFile(
        path.join(root, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            module: 'preserve',
            target: 'es2022',
            lib: ['es2022'],
            noEmit: true,
            strict: true,
            types: [],
          },
          include: ['typed'],
        }),
      )
      vi.mocked(loadConfig).mockResolvedValue(null)
      let listed = await listMutants({ paths: ['typed'], cwd: root })
      labelIds = listed.files[0]!.mutants.map(mutant => mutant.id)
    })

    beforeEach(async () => {
      await writeFile(path.join(root, 'typed/name.d.ts'), nameType)
      await mkdir(path.join(root, 'node_modules'), { recursive: true })
      await symlink(
        locatePackage('typescript', process.cwd())!,
        path.join(root, 'node_modules/typescript'),
      )
    })

    afterEach(async () => {
      await rm(path.join(root, 'node_modules'), {
        recursive: true,
        force: true,
      })
    })

    afterAll(async () => {
      await rm(path.join(root, 'tsconfig.json'))
      await rm(path.join(root, 'typed'), { recursive: true })
    })

    it('saves the verdicts but not the dry run once the signal aborts during the check', async () => {
      vi.mocked(saveDrySnapshot).mockClear()
      let { controller, error } = await interrupt(
        () => createWorld(),
        aborting => ({
          onProgress: event => {
            if (event.kind === 'typecheck-start') {
              aborting.abort()
            }
          },
          paths: ['typed'],
        }),
      )

      expect(error).toBe(controller.signal.reason)
      expect(saveDrySnapshot).not.toHaveBeenCalled()

      let { result, fake } = await run(createWorld(), { paths: ['typed'] })

      expect(fake.calls.isolated).toStrictEqual([])
      expect(result.results.every(entry => entry.cached)).toBe(true)
      expect(result.results.map(entry => entry.status)).toContain(
        'CompileError',
      )
    })

    it('marks the survivors whose mutant does not type-check after the run', async () => {
      let events: RunEvent[] = []
      let { result } = await run(createWorld(), {
        onProgress: event => {
          events.push(event)
        },
        paths: ['typed'],
      })
      let { timing } = result

      expect(summarize(result)).toStrictEqual(checkedVerdicts)
      expect(events.slice(-2)).toStrictEqual([
        { kind: 'typecheck-start', mutants: 5 },
        { kind: 'verdicts', survived: 3, timeout: 0, killed: 0, error: 0 },
      ])
      expect(timing.typecheck).toBeGreaterThan(0)
      expect(timing.total).toBeCloseTo(
        timing.startup + timing.dryRun + timing.isolated + timing.typecheck!,
        -1,
      )
    })

    it('checks the types of cached verdicts again, also when the run replays its saved dry run', async () => {
      await run(createWorld(), { paths: ['typed'] })
      let { result, fake } = await run(createWorld(), { paths: ['typed'] })

      expect(fake.context).toBeNull()
      expect(summarize(result)).toStrictEqual(
        checkedVerdicts.map(verdict => `${verdict} cached`),
      )
    })

    it('checks the types again once only a declaration changed, though the verdicts come from the cache', async () => {
      let first = await run(createWorld(), { paths: ['typed'] })
      await writeFile(
        path.join(root, 'typed/name.d.ts'),
        'type Name = string\n',
      )
      let { result } = await run(createWorld(), { paths: ['typed'] })

      expect(first.result.results.map(entry => entry.status)).toContain(
        'CompileError',
      )
      expect(summarize(result)).toStrictEqual([
        "'' Survived cached",
        'name?.trim() Survived cached',
        'name Survived cached',
        'name.trim() Survived cached',
        "'mootant' Survived cached",
      ])
    })

    it('leaves the survivors as they are when the type check is off', async () => {
      useRunConfig({ typecheck: false })
      let off = await run(createWorld(), { paths: ['typed'], cache: false })
      let on = await run(createWorld(), {
        paths: ['typed'],
        typecheck: true,
        cache: false,
      })

      expect(summarize(off.result)).toStrictEqual([
        "'' Survived",
        'name?.trim() Survived',
        'name Survived',
        'name.trim() Survived',
        "'mootant' Survived",
      ])
      expect(off.result.timing.typecheck).toBeNull()
      expect(summarize(on.result)).toStrictEqual(checkedVerdicts)
    })
  })
})
