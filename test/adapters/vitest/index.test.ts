import { readFile, readdir, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { VitestAdapterOptions } from '../../../adapters/vitest/index'
import type { BatchSession } from '../../../types/adapter/adapter-session'
import type { MutantResult } from '../../../types/run/mutant-result'

import { createWorkDirectory } from '../../../core/run/create-work-directory'
import { startVitestHost } from '../../../adapters/vitest/start-vitest-host'
import { listOptionKeys } from '../../helpers/list-option-keys'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { vitestAdapter } from '../../../adapters/vitest/index'
import { runMutants } from '../../../core/run-mutants'
import { version } from '../../../package.json'

/**
 * The sessions run in this process, for coverage and speed; the contract and
 * environment tests run them in processes of their own.
 */
vi.mock(import('../../../adapters/vitest/start-vitest-host'), async () => {
  let { startVitestSession } =
    await import('../../../adapters/vitest/start-vitest-session')
  return { startVitestHost: vi.fn(startVitestSession) }
})

/**
 * Verdicts of the fixture `unhandled` that do not depend on how Vitest treats
 * unhandled errors, by mode: mutants that fail an assertion, and mutants that
 * change nothing the tests see.
 */
const SETTLED_VERDICTS = {
  fast: [
    'src/events.ts | boolean-literal | false | Killed | batch | - | assertion',
    'src/events.ts | comparison-operator | true | Survived | isolated | batch-survivor | -',
    'src/events.ts | condition | false | Survived | isolated | batch-survivor | -',
    'src/events.ts | return-value | 0 | Killed | batch | - | assertion',
  ],
  isolated: [
    'src/events.ts | boolean-literal | false | Killed | isolated | - | assertion',
    'src/events.ts | comparison-operator | true | Survived | isolated | - | -',
    'src/events.ts | condition | false | Survived | isolated | - | -',
    'src/events.ts | return-value | 0 | Killed | isolated | - | assertion',
  ],
}

/**
 * Verdicts of the mutants of the fixture `unhandled` that only cause an
 * unhandled error, by mode, when a plain run fails on both errors: a batch try
 * with an unhandled error is doubtful.
 */
const COUNTED_VERDICTS = {
  fast: [
    'src/events.ts | comparison-operator | false | Killed | isolated | doubtful | stray-error',
    'src/events.ts | condition | true | Killed | isolated | doubtful | stray-error',
  ],
  isolated: [
    'src/events.ts | comparison-operator | false | Killed | isolated | - | stray-error',
    'src/events.ts | condition | true | Killed | isolated | - | stray-error',
  ],
}

/**
 * Verdicts of the mutants of the fixture `unhandled` that only cause an
 * unhandled error, by mode, when a plain run passes despite both errors: their
 * batch tries pass, so they are rechecked as survivors.
 */
const IGNORED_VERDICTS = {
  fast: [
    'src/events.ts | comparison-operator | false | Survived | isolated | batch-survivor | -',
    'src/events.ts | condition | true | Survived | isolated | batch-survivor | -',
  ],
  isolated: [
    'src/events.ts | comparison-operator | false | Survived | isolated | - | -',
    'src/events.ts | condition | true | Survived | isolated | - | -',
  ],
}

/**
 * Root of the fixture project, with its own Vitest configuration.
 */
let runnerRoot = path.resolve(import.meta.dirname, '../../fixtures/runner')

/**
 * Root of a fixture project whose mutants fail an assertion or only cause an
 * unhandled error: `listener` calls an undefined listener from a timer, and
 * `value !== null` leaves a rejection without a handler. It has a Vitest
 * configuration file for each way a plain run treats such errors; its project
 * `listener` has a test file that listens for unhandled rejections itself.
 */
let unhandledRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/unhandled',
)

/**
 * Root of a fixture project that turns test locations on. Its only test reaches
 * the mutants and checks nothing but its own line, so every mutant survives
 * when the units see the project's setting.
 */
let taskLocationRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/task-location',
)

/**
 * Root of a fixture project whose tests load two source files only through an
 * `import()` with a computed specifier: `sum` in a test file, `product` in a
 * helper that a test file imports. Another test file runs both and checks
 * nothing. Its configuration `vitest.reject.ts` runs only the test file of
 * `sum`, with a plugin that rejects the text with mutants of `sum`.
 */
let computedRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/computed-import',
)

/**
 * Root of a fixture TypeScript project with `tsconfig.json`, whose test reads
 * the code of a coupon that is defined, so the mutants that drop the optional
 * chain or the default of a missing coupon survive the tests but do not
 * type-check.
 */
let typecheckRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/typecheck',
)

/**
 * Root of a fixture project whose test files stop before their tests reach the
 * mutant the second time they load, in the first unit of its mutant: one runs a
 * test into its own timeout before the test that kills the mutant, another
 * fails its suite hook, and a third fails to load. Another test file reaches
 * the mutants of the first two and checks nothing. Each load adds a line to a
 * file named after its test file in the directory `MOOTANT_LOADS` names.
 */
let stoppedRoot = path.resolve(import.meta.dirname, '../../fixtures/stopped')

/**
 * Root of a fixture project whose test file requires a CommonJS module through
 * Node's own loader, past Vite's module runner.
 */
let compileCacheRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/compile-cache',
)

/**
 * Root of a fixture project whose Vitest projects get a Vite server of their
 * own in several ways. Its configuration `vitest.vm.ts` declares one project,
 * with its own root, on the `vmThreads` pool; in `vitest.inject.ts` a plugin
 * adds the project `injected` as Vitest starts.
 */
let projectsRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/equivalence/projects',
)

/**
 * Summarizes a verdict for comparison.
 *
 * @param result - Verdict of a mutant.
 * @returns File, mutator, replacement and how the mutant ended.
 */
function summarizeVerdict(result: MutantResult): string {
  return [
    result.mutant.file,
    result.mutant.mutator,
    result.mutant.replacement.replaceAll(/\s+/gu, ' '),
    result.status,
    result.path ?? '-',
    result.isolatedBecause ?? '-',
    result.cause ?? '-',
  ].join(' | ')
}

describe('vitestAdapter', () => {
  afterEach(() => {
    vi.mocked(startVitestHost).mockReset()
  })

  it("creates a batch adapter with parallel units and mootant's version that starts the process of a Vitest session", async () => {
    let session = {} as BatchSession
    vi.mocked(startVitestHost).mockResolvedValue(session)
    let context = {} as AdapterContext
    let adapter = vitestAdapter({ config: 'vitest.unit.ts' })

    expect(adapter).toMatchObject({
      parallelUnits: true,
      name: 'vitest',
      batch: true,
      version,
    })
    await expect(adapter.start(context)).resolves.toBe(session)
    expect(startVitestHost).toHaveBeenCalledWith(context, {
      config: 'vitest.unit.ts',
    })

    await vitestAdapter().start(context)

    expect(startVitestHost).toHaveBeenLastCalledWith(context, {})
  })

  it('gives a saved dry run another key with any other option', () => {
    let keys = listOptionKeys<VitestAdapterOptions>(
      vitestAdapter,
      { config: 'vitest.unit.ts' },
      { config: 'vitest.e2e.ts' },
    )

    expect([...new Set(keys)]).toHaveLength(3)
  })

  it('runs every mutant of a project isolated by default', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: runnerRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
    })

    expect(result.mode).toBe('isolated')
    expect(result.diagnostics).toStrictEqual([])
    /**
     * The timeout of `settle` is confirmed, and the kills of the first run are
     * repeated, in a second isolated run.
     */
    expect(result.runs).toStrictEqual({ isolated: 2, dry: 1 })
    expect(result.results.map(summarizeVerdict).toSorted()).toStrictEqual(
      [
        'src/around.ts | arithmetic-operator | value / 2 | Killed | isolated | - | assertion',
        'src/around.ts | number-literal | 3 | Killed | isolated | - | assertion',
        'src/collect.ts | arithmetic-operator | value / 3 | Killed | isolated | - | hook-error',
        'src/collect.ts | number-literal | 4 | Killed | isolated | - | hook-error',
        'src/counter.ts | assignment-operator | count -= 1 | Killed | isolated | - | assertion',
        'src/counter.ts | number-literal | 1 | Survived | isolated | static | -',
        'src/counter.ts | number-literal | 2 | Survived | isolated | - | -',
        'src/counter.ts | return-value | 0 | Killed | isolated | - | assertion',
        'src/limits.ts | arithmetic-operator | 3 / 4 | Killed | isolated | static | assertion',
        'src/limits.ts | number-literal | 4 | Killed | isolated | static | assertion',
        'src/limits.ts | number-literal | 5 | Killed | isolated | static | assertion',
        'src/math.ts | arithmetic-operator | left - right | Killed | isolated | - | assertion',
        'src/math.ts | comparison-operator | value != 0 | Survived | isolated | - | -',
        'src/math.ts | comparison-operator | value > 1 | Killed | isolated | - | assertion',
        'src/math.ts | comparison-operator | value > 1 | Killed | isolated | - | assertion',
        'src/math.ts | comparison-operator | value >= 0 | Killed | isolated | - | assertion',
        'src/math.ts | comparison-operator | value >= 0 | Survived | isolated | - | -',
        'src/math.ts | number-literal | 1 | Killed | isolated | - | assertion',
        'src/math.ts | update-operator | steps-- | Killed | isolated | - | assertion',
        'src/ready.ts | boolean-literal | false | Killed | isolated | - | assertion',
        'src/ready.ts | boolean-literal | true | Survived | isolated | static | -',
        'src/ready.ts | return-value | false | Killed | isolated | - | assertion',
        'src/ready.ts | return-value | true | Survived | isolated | - | -',
        'src/ready.ts | statement-removal | ; | Killed | isolated | - | assertion',
        'src/settle.ts | condition | false | Timeout | isolated | - | time-limit',
        'src/settle.ts | condition | true | Survived | isolated | - | -',
        'src/settle.ts | missing-await | new Promise(resolve => { setTimeout(resolve, Number(quick ? 1 : 4000)) }) | Survived | isolated | - | -',
        'src/settle.ts | number-literal | 2 | Survived | isolated | - | -',
        'src/settle.ts | number-literal | 4001 | NoCoverage | - | - | -',
        "src/settle.ts | string-literal | '' | Killed | isolated | - | assertion",
      ].toSorted(),
    )
  }, 30_000)

  it('runs the mutants of a project on the batch and isolated paths in fast mode', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: runnerRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
      fast: true,
    })

    expect(result.runner).toBe('vitest')
    expect(result.diagnostics).toStrictEqual([])
    expect(result.runs).toStrictEqual({
      confirmation: 1,
      isolated: 2,
      recovery: 1,
      batch: 1,
      dry: 1,
    })
    expect(result.results.map(summarizeVerdict).toSorted()).toStrictEqual(
      [
        /**
         * An aroundEach teardown assertion fails after the try.
         */
        'src/around.ts | arithmetic-operator | value / 2 | Killed | batch | - | assertion',
        'src/around.ts | number-literal | 3 | Killed | batch | - | assertion',
        /**
         * An afterAll assertion fails after every test passed.
         */
        'src/collect.ts | arithmetic-operator | value / 3 | Killed | isolated | doubtful | hook-error',
        'src/collect.ts | number-literal | 4 | Killed | isolated | doubtful | hook-error',
        /**
         * A test that does not reach the mutant sees the state it left.
         */
        'src/counter.ts | assignment-operator | count -= 1 | Killed | isolated | batch-survivor | assertion',
        'src/counter.ts | number-literal | 1 | Survived | isolated | static | -',
        'src/counter.ts | number-literal | 2 | Survived | isolated | batch-survivor | -',
        'src/counter.ts | return-value | 0 | Killed | batch | - | assertion',
        'src/limits.ts | arithmetic-operator | 3 / 4 | Killed | isolated | static | assertion',
        'src/limits.ts | number-literal | 4 | Killed | isolated | static | assertion',
        'src/limits.ts | number-literal | 5 | Killed | isolated | static | assertion',
        'src/math.ts | arithmetic-operator | left - right | Killed | batch | - | assertion',
        'src/math.ts | comparison-operator | value != 0 | Survived | isolated | batch-survivor | -',
        'src/math.ts | comparison-operator | value > 1 | Killed | batch | - | assertion',
        'src/math.ts | comparison-operator | value > 1 | Killed | batch | - | assertion',
        'src/math.ts | comparison-operator | value >= 0 | Killed | batch | - | assertion',
        'src/math.ts | comparison-operator | value >= 0 | Survived | isolated | batch-survivor | -',
        'src/math.ts | number-literal | 1 | Killed | batch | - | assertion',
        'src/math.ts | update-operator | steps-- | Killed | batch | - | assertion',
        'src/ready.ts | boolean-literal | false | Killed | batch | - | assertion',
        'src/ready.ts | boolean-literal | true | Survived | isolated | static | -',
        'src/ready.ts | return-value | false | Killed | batch | - | assertion',
        'src/ready.ts | return-value | true | Survived | isolated | batch-survivor | -',
        /**
         * The control try before it left the flag set; a fresh module did not.
         */
        'src/ready.ts | statement-removal | ; | Killed | isolated | batch-survivor | assertion',
        'src/settle.ts | condition | false | Timeout | batch | - | time-limit',
        'src/settle.ts | condition | true | Survived | isolated | batch-survivor | -',
        'src/settle.ts | missing-await | new Promise(resolve => { setTimeout(resolve, Number(quick ? 1 : 4000)) }) | Survived | isolated | batch-survivor | -',
        'src/settle.ts | number-literal | 2 | Survived | isolated | batch-survivor | -',
        'src/settle.ts | number-literal | 4001 | NoCoverage | - | - | -',
        "src/settle.ts | string-literal | '' | Killed | batch | - | assertion",
      ].toSorted(),
    )
    await expect(readdir(runnerRoot)).resolves.toStrictEqual([
      'lib',
      'src',
      'test',
      'vitest.config.ts',
    ])
  }, 30_000)

  it.each([
    {
      /**
       * A plain run fails on both errors.
       */
      messages: ['listener is not a function', 'settled late'],
      config: 'vitest.config.ts',
      ...COUNTED_VERDICTS,
    },
    {
      /**
       * The filter drops only errors of ResizeObserver.
       */
      messages: ['listener is not a function', 'settled late'],
      config: 'vitest.keep.ts',
      ...COUNTED_VERDICTS,
    },
    {
      /**
       * A plain run prints both errors and passes.
       */
      config: 'vitest.ignore.ts',
      ...IGNORED_VERDICTS,
      messages: [],
    },
    {
      /**
       * The filter drops both errors, so a plain run prints none and passes.
       */
      config: 'vitest.drop.ts',
      ...IGNORED_VERDICTS,
      messages: [],
    },
    {
      /**
       * The filter drops only the error of the listener.
       */
      fast: [
        'src/events.ts | comparison-operator | false | Killed | isolated | doubtful | stray-error',
        'src/events.ts | condition | true | Survived | isolated | batch-survivor | -',
      ],
      isolated: [
        'src/events.ts | comparison-operator | false | Killed | isolated | - | stray-error',
        'src/events.ts | condition | true | Survived | isolated | - | -',
      ],
      config: 'vitest.filter.ts',
      messages: ['settled late'],
    },
  ])(
    'decides mutants that only cause unhandled errors as a plain run with $config does',
    async ({ isolated, messages, config, fast }) => {
      let options = {
        builtIns: createBuiltIns('vitest', vitestAdapter({ config })),
        cwd: unhandledRoot,
        paths: ['src'],
        concurrency: 2,
        cache: false,
      }
      let byDefault = await runMutants(options)
      let quick = await runMutants({ ...options, fast: true })

      expect([byDefault.diagnostics, quick.diagnostics]).toStrictEqual([[], []])
      expect(byDefault.results.map(summarizeVerdict).toSorted()).toStrictEqual(
        [...SETTLED_VERDICTS.isolated, ...isolated].toSorted(),
      )
      expect(quick.results.map(summarizeVerdict).toSorted()).toStrictEqual(
        [...SETTLED_VERDICTS.fast, ...fast].toSorted(),
      )
      expect(
        byDefault.results
          .filter(result => result.cause === 'stray-error')
          .map(result => result.message!)
          .toSorted(),
      ).toStrictEqual(messages)
    },
    30_000,
  )

  it('leaves an unhandled rejection to a listener of the test file, as a plain run does', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: path.join(unhandledRoot, 'listener'),
      paths: ['src'],
      concurrency: 2,
      cache: false,
    })

    expect(result.diagnostics).toStrictEqual([])
    expect(result.results.map(summarizeVerdict).toSorted()).toStrictEqual([
      'src/settle.ts | comparison-operator | false | Survived | isolated | - | -',
      'src/settle.ts | comparison-operator | true | Survived | isolated | - | -',
      'src/settle.ts | return-value | 0 | Killed | isolated | - | assertion',
    ])
  }, 30_000)

  it('keeps the test locations a project turns on in every unit, as a plain run does', async () => {
    let options = {
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: taskLocationRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
    }
    let byDefault = await runMutants(options)
    let quick = await runMutants({ ...options, fast: true })

    expect([byDefault.diagnostics, quick.diagnostics]).toStrictEqual([[], []])
    expect(byDefault.results.map(summarizeVerdict)).toStrictEqual([
      'src/sum.ts | arithmetic-operator | left - right | Survived | isolated | - | -',
    ])
    expect(quick.results.map(summarizeVerdict)).toStrictEqual([
      'src/sum.ts | arithmetic-operator | left - right | Survived | isolated | batch-survivor | -',
    ])
  }, 30_000)

  it('runs a test file that loads a mutated file through a computed import, but not one whose helper does', async () => {
    let options = {
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: computedRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
    }
    let byDefault = await runMutants(options)
    let quick = await runMutants({ ...options, fast: true })

    expect([byDefault.diagnostics, quick.diagnostics]).toStrictEqual([[], []])
    expect(byDefault.results.map(summarizeVerdict)).toStrictEqual([
      'src/product.ts | arithmetic-operator | left / right | Survived | isolated | - | -',
      'src/sum.ts | arithmetic-operator | left - right | Killed | isolated | - | assertion',
    ])
    expect(quick.results.map(summarizeVerdict)).toStrictEqual([
      'src/product.ts | arithmetic-operator | left / right | Survived | isolated | batch-survivor | -',
      'src/sum.ts | arithmetic-operator | left - right | Killed | batch | - | assertion',
    ])
  }, 30_000)

  it('marks the survivors whose mutant does not type-check as compile errors, unless the type check is off', async () => {
    let options = {
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: typecheckRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
    }
    let checked = await runMutants(options)
    let unchecked = await runMutants({ ...options, typecheck: false })

    expect([checked.diagnostics, unchecked.diagnostics]).toStrictEqual([[], []])
    expect(checked.results.map(summarizeVerdict)).toStrictEqual([
      'src/coupon.ts | logical-operator | coupon?.code | CompileError | isolated | - | -',
      "src/coupon.ts | logical-operator | coupon?.code || 'none' | Survived | isolated | - | -",
      'src/coupon.ts | optional-chaining | coupon.code | CompileError | isolated | - | -',
      "src/coupon.ts | string-literal | '' | NoCoverage | - | - | -",
    ])
    expect(
      checked.results.flatMap(result =>
        result.status === 'CompileError' ? [result.message] : [],
      ),
    ).toStrictEqual([
      "TS2322: Type 'string | undefined' is not assignable to type 'string'.",
      "TS18048: 'coupon' is possibly 'undefined'.",
    ])
    expect(checked.timing.typecheck).toBeGreaterThan(0)
    expect(unchecked.results.map(summarizeVerdict)).toStrictEqual([
      'src/coupon.ts | logical-operator | coupon?.code | Survived | isolated | - | -',
      "src/coupon.ts | logical-operator | coupon?.code || 'none' | Survived | isolated | - | -",
      'src/coupon.ts | optional-chaining | coupon.code | Survived | isolated | - | -',
      "src/coupon.ts | string-literal | '' | NoCoverage | - | - | -",
    ])
    expect(unchecked.timing.typecheck).toBeNull()
  }, 30_000)

  it('drops a mutated file whose text with mutants a plugin rejects as a computed import loads it', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns(
        'vitest',
        vitestAdapter({ config: 'vitest.reject.ts' }),
      ),
      cwd: computedRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
    })

    let broken =
      'Tests that depend on src/sum.ts fail only with mootant\'s switched files, such as "adds through an import with a computed specifier" in test/computed.test.ts (The text with mutants of src/sum.ts is rejected); its mutants are not run.'

    expect(result.runs.dry).toBe(4)
    expect(
      result.diagnostics.map(({ severity, message, code, file }) => ({
        severity,
        message,
        code,
        file,
      })),
    ).toStrictEqual([
      {
        code: 'instrumentation-break',
        file: 'src/sum.ts',
        severity: 'error',
        message: broken,
      },
      {
        message:
          "No test loaded src/product.ts through the test runner's transform: no test imports it, or tests import a built copy, an external or a pre-bundled dependency.",
        file: 'src/product.ts',
        code: 'never-served',
        severity: 'warning',
      },
    ])
    expect(result.results.map(summarizeVerdict)).toStrictEqual([
      'src/product.ts | arithmetic-operator | left / right | NoCoverage | - | - | -',
      'src/sum.ts | arithmetic-operator | left - right | Error | - | - | -',
    ])
  }, 30_000)

  it('rejects an unsupported setting of a project with a Vite server of its own', async () => {
    await expect(
      runMutants({
        builtIns: createBuiltIns(
          'vitest',
          vitestAdapter({ config: 'vitest.vm.ts' }),
        ),
        paths: ['packages/a/src'],
        cwd: projectsRoot,
        concurrency: 2,
        cache: false,
      }),
    ).rejects.toThrow(
      'mootant needs the forks or threads pool; project "a" uses the vmThreads pool.',
    )
  }, 30_000)

  it('rejects a project that a plugin adds as Vitest starts', async () => {
    await expect(
      runMutants({
        builtIns: createBuiltIns(
          'vitest',
          vitestAdapter({ config: 'vitest.inject.ts' }),
        ),
        paths: ['shared/src'],
        cwd: projectsRoot,
        concurrency: 2,
        cache: false,
      }),
    ).rejects.toThrow(
      'Vitest did not hand project "injected" to mootant, as happens to projects that plugins add with injectTestProjects; set vitestAdapter({ config }) to a configuration without them.',
    )
  }, 30_000)

  it('runs a unit once more when a test running out of time, a failed suite hook or a failed load kept its tests from reaching the mutant, and takes the verdict of that run', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-loads-'))
    /**
     * Files in a folder of caches count for nothing, so a unit that writes
     * there still ends at a try that ran out of time.
     */
    let loads = path.join(directory, 'node_modules/.cache')
    await mkdir(loads, { recursive: true })
    vi.stubEnv('MOOTANT_LOADS', loads)
    try {
      let result = await runMutants({
        builtIns: createBuiltIns('vitest', vitestAdapter()),
        cwd: stoppedRoot,
        paths: ['src'],
        concurrency: 2,
        cache: false,
      })

      expect(result.diagnostics).toStrictEqual([])
      expect(result.runs).toStrictEqual({ isolated: 3, dry: 1 })
      expect(result.results.map(summarizeVerdict).toSorted()).toStrictEqual([
        'src/difference.ts | arithmetic-operator | left + right | Killed | isolated | - | assertion',
        'src/product.ts | arithmetic-operator | left / right | Killed | isolated | - | assertion',
        'src/sum.ts | arithmetic-operator | left - right | Killed | isolated | - | assertion',
      ])
      await expect(
        Promise.all(
          ['sum', 'product', 'difference'].map(name =>
            readFile(path.join(loads, name), 'utf8'),
          ),
        ),
      ).resolves.toStrictEqual([
        'load\nload\nload\nload\n',
        'load\nload\nload\nload\n',
        'load\nload\nload\nload\n',
      ])
    } finally {
      /* Cspell:disable-next-line */
      vi.unstubAllEnvs()
      await rm(directory, { recursive: true, force: true })
    }
  }, 30_000)

  it('keeps a compile cache of the workers in the work directory', async () => {
    vi.stubEnv('NODE_DISABLE_COMPILE_CACHE', undefined)
    vi.stubEnv('NODE_COMPILE_CACHE', undefined)
    let work = await createWorkDirectory()
    let session = await vitestAdapter().start({
      workDirectory: work.path,
      root: compileCacheRoot,
      concurrency: 1,
      files: [],
    })
    try {
      let dry = await session.dryRun({
        related: [path.join(compileCacheRoot, 'vitest.config.ts')],
        timeouts: { file: 60_000, test: 60_000 },
        instrumented: true,
        repeat: false,
        files: null,
      })
      let cache = path.join(work.path, 'compile-cache')
      let [folder] = await readdir(cache)

      expect(dry.tests.map(test => test.tries.length)).toStrictEqual([1])
      expect(dry.tests[0]!.tries[0]!.failed).toBe(false)
      expect(folder).toMatch(/^v\d/u)
      await expect(
        readdir(path.join(cache, folder!)),
      ).resolves.not.toStrictEqual([])
    } finally {
      await session.close()
      await work.remove()
      /* Cspell:disable-next-line */
      vi.unstubAllEnvs()
    }
  }, 30_000)

  it('reports controls, hung workers and crashes', async () => {
    let work = await createWorkDirectory()
    let session = await vitestAdapter({ config: 'vitest.config.ts' }).start({
      workDirectory: work.path,
      root: runnerRoot,
      concurrency: 2,
      files: [],
    })
    try {
      let behavior = path.join(runnerRoot, 'test/behavior.test.ts')
      let probe = path.join(runnerRoot, 'test/probe.test.ts')
      let math = path.join(runnerRoot, 'test/math.test.ts')

      await expect(session.listTestFiles()).resolves.toContain(probe)

      /**
       * Every test file depends on the Vitest configuration, so all of them
       * run.
       */
      let dry = await session.dryRun({
        related: [path.join(runnerRoot, 'vitest.config.ts')],
        timeouts: { file: 60_000, test: 60_000 },
        instrumented: true,
        repeat: true,
        files: null,
      })
      let ids = new Map(dry.tests.map(test => [test.name, test.id]))

      expect(dry.files.map(file => file.file)).toContain(probe)
      expect(dry.tests.find(test => test.name === 'spins')).toMatchObject({
        tries: [
          { covers: ['spin'], failed: false, mutant: null },
          { covers: ['spin'], failed: false, mutant: null },
        ],
        file: probe,
        line: 9,
      })

      expect(dry.tests.find(test => test.name === 'snapshots')).toMatchObject({
        tries: [
          {
            message: expect.stringMatching(/snapshot/iu) as string,
            failed: true,
          },
          { failed: true },
        ],
      })
      await expect(
        readdir(path.join(runnerRoot, 'test')),
      ).resolves.not.toContain('__snapshots__')

      let limits = { load: { hitLimit: 1000, timeout: 1000 }, total: 2000 }
      let batch = await session.runBatch({
        units: [
          {
            tests: [
              {
                id: ids.get('spins')!,
                mutants: ['spin'],
                hitLimit: 1000,
                timeout: 200,
              },
            ],
            project: '',
            file: probe,
            limits,
          },
          {
            tests: [
              {
                mutants: ['fail', 'other'],
                id: ids.get('fails')!,
                hitLimit: 1000,
                timeout: 200,
              },
            ],
            project: '',
            file: probe,
            limits,
          },
          {
            tests: [
              {
                mutants: ['skip', 'after'],
                id: ids.get('skips')!,
                hitLimit: 1000,
                timeout: 200,
              },
              {
                id: ids.get('fakes timers')!,
                mutants: ['sleep', 'later'],
                hitLimit: 1000,
                timeout: 200,
              },
            ],
            file: behavior,
            project: '',
            limits,
          },
          {
            tests: [
              {
                id: ids.get('adds')!,
                mutants: ['other'],
                hitLimit: 1000,
                timeout: 200,
              },
            ],
            project: '',
            file: math,
            limits,
          },
        ],
      })

      let names = new Map(dry.tests.map(test => [test.id, test.name]))

      expect(batch.incomplete).toStrictEqual([
        { message: expect.any(String) as string, reason: 'hang', unit: 0 },
        {
          message: expect.any(String) as string,
          reason: 'abandoned',
          unit: 2,
        },
      ])
      expect(
        batch.tries.map(facts => [
          facts.unit,
          names.get(facts.test),
          facts.mutant,
          facts.failed,
          facts.timedOut,
          facts.skipped,
        ]),
      ).toStrictEqual([
        [0, 'spins', 'spin', false, true, false],
        [1, 'spins', null, false, false, false],
        [1, 'crashes', null, false, false, false],
        [1, 'fails', null, false, false, false],
        [1, 'fails', 'fail', true, false, false],
        [1, 'fails', null, false, false, false],
        [1, 'fails', 'other', false, false, false],
        [1, 'fails', null, false, false, false],
        [2, 'skips', null, false, false, false],
        [2, 'skips', 'skip', false, false, true],
        [2, 'fakes timers', null, false, false, false],
        [2, 'fakes timers', 'sleep', false, true, false],
        [3, 'adds', null, false, false, false],
        [3, 'adds', 'other', false, false, false],
        [3, 'adds', null, false, false, false],
      ])
      expect(batch.hookErrors).toStrictEqual([])

      let isolated = await session.runIsolated({
        units: [
          {
            limits: { hitLimit: 1000, timeout: 2000 },
            mutant: 'crash',
            project: '',
            file: probe,
          },
          {
            limits: { hitLimit: 1000, timeout: 2000 },
            mutant: 'fail',
            project: '',
            file: probe,
          },
        ],
      })

      expect(
        isolated.units
          .toSorted((left, right) => left.unit - right.unit)
          .map(unit => [
            unit.unit,
            unit.incomplete,
            unit.reached,
            unit.tests.map(facts => facts.failed),
          ]),
      ).toStrictEqual([
        [0, 'crash', false, []],
        [1, null, true, [true]],
      ])

      let hang = path.join(runnerRoot, 'test/hang.test.ts')
      let hung = await session.dryRun({
        related: [path.join(runnerRoot, 'lib/hang.ts')],
        timeouts: { file: 5000, test: 321 },
        instrumented: true,
        repeat: true,
        files: null,
      })

      expect(hung.hung).toStrictEqual([
        {
          test: ids.get('loops on the second call'),
          name: 'loops on the second call',
          file: hang,
        },
      ])
    } finally {
      await session.close()
      await session.close()
      await work.remove()
    }
  }, 30_000)
})
