import type { MockInstance, Mock } from 'vitest'

import { writeFile, readFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { RunProgress } from '../../cli/create-run-progress'
import type { RunReport } from '../../types/report/run-report'
import type { RunOptions } from '../../cli/parse-arguments'
import type { RunResult } from '../../types/run/run-result'
import type { LiveRun } from '../../types/cli/live-run'

import { formatGithubAnnotations } from '../../cli/report/format-github-annotations'
import { formatRunAgentReport } from '../../cli/report/format-run-agent-report'
import { formatRunTextReport } from '../../cli/report/format-run-text-report'
import { formatGithubSummary } from '../../cli/report/format-github-summary'
import { formatSarifReport } from '../../cli/report/format-sarif-report'
import { createGitLocator } from '../../cli/report/create-git-locator'
import { getBuiltInAdapters } from '../../cli/get-built-in-adapters'
import { buildRunReport } from '../../cli/report/build-run-report'
import { getRepositoryPath } from '../../cli/get-repository-path'
import { createRunProgress } from '../../cli/create-run-progress'
import { slimRunReport } from '../../cli/report/slim-run-report'
import { getFileScores } from '../../cli/report/get-file-scores'
import { createTextStyle } from '../helpers/create-text-style'
import { createRunResult } from '../helpers/create-run-result'
import { writeReportFile } from '../../cli/write-report-file'
import { watchInterrupts } from '../../cli/watch-interrupts'
import { runMutation } from '../../cli/run-mutation'
import { runMutants } from '../../core/run-mutants'
import { startUi } from '../../cli/ui/start-ui'
import { version } from '../../package.json'

vi.mock(import('../../core/run-mutants'))
vi.mock(import('../../cli/report/format-github-summary'), { spy: true })
vi.mock(import('../../cli/report/create-git-locator'), { spy: true })
vi.mock(import('../../cli/report/format-sarif-report'), { spy: true })
vi.mock(import('../../cli/get-repository-path'))
vi.mock(import('../../cli/write-report-file'), { spy: true })
vi.mock(import('../../cli/create-run-progress'))
vi.mock(import('../../cli/watch-interrupts'))
vi.mock(import('../../cli/ui/start-ui'), () => ({
  startUi: vi.fn<typeof startUi>(),
}))

/**
 * Runs `mootant run src --ui` with a page that ends at once, and hands back the
 * functions the page lists and runs the mutants with.
 *
 * @param options - Options that differ from those of `runSource`, besides
 *   `--ui`.
 * @returns Functions that list the mutants and run them once for the page.
 */
async function startPage(options: Partial<RunOptions> = {}): Promise<{
  list: Parameters<typeof startUi>[1]
  run: Parameters<typeof startUi>[2]
}> {
  vi.mocked(startUi).mockResolvedValue()
  await runSource({ ...options, ui: true })
  let [, list, run] = vi.mocked(startUi).mock.calls[0]!
  return { list, run }
}

/**
 * Runs `mootant run src` with the result the mocked core resolves.
 *
 * @param options - Options that differ from a text report without verbosity,
 *   mutant ids or `--all`.
 * @returns Promise of the command.
 */
function runSource(options: Partial<RunOptions> = {}): Promise<void> {
  return runMutation({
    paths: ['src'],
    verbose: false,
    format: 'text',
    mutantIds: [],
    all: false,
    ...options,
  })
}

/**
 * Creates what a run of the page gets: a controller of its own, which Stop on
 * the page aborts, and a listener of its events.
 *
 * @returns Controller and mocked listener of a run of the page.
 */
function createLive(): {
  onProgress: Mock<LiveRun['onProgress']>
  controller: AbortController
} {
  return {
    onProgress: vi.fn<LiveRun['onProgress']>(),
    controller: new AbortController(),
  }
}

/**
 * Runs `mootant run src --ui` with a page that ends at once, and hands back the
 * function the page runs the mutants with.
 *
 * @param options - Options that differ from those of `runSource`, besides
 *   `--ui`.
 * @returns Function that runs the mutants once for the page.
 */
async function startLive(
  options: Partial<RunOptions> = {},
): Promise<Parameters<typeof startUi>[2]> {
  let { run } = await startPage(options)
  return run
}

/**
 * Builds the result of a passing run that writes `mootant.sarif`.
 *
 * @returns Result of a run.
 */
function createSarifResult(): RunResult {
  return {
    ...createPassingResult(),
    reports: [{ file: path.resolve('mootant.sarif'), format: 'sarif' }],
  }
}

/**
 * Builds a run result that passes: its mutant without a verdict is killed.
 *
 * @returns Result of a run.
 */
function createPassingResult(): ReturnType<typeof createRunResult> {
  let result = createRunResult()
  result.results[3]!.status = 'Killed'
  return result
}

/**
 * Formats of reports for programs, which keep stdout for the report alone, each
 * with how it prints a report of `mootant run src`.
 */
const DOCUMENT_FORMATS = [
  {
    print: (report: RunReport) => JSON.stringify(slimRunReport(report)),
    format: 'json' as const,
  },
  {
    print: (report: RunReport) =>
      formatRunAgentReport(report, { recheck: 'mootant run src' }),
    format: 'agent' as const,
  },
]

/**
 * Formats the full report of `mootant run src`, as `--json --all --verbose`
 * prints it, with the line break after it.
 *
 * @param result - Result of the run.
 * @returns Contents of its JSON report file.
 */
function formatFullReport(result: RunResult): string {
  let report = buildRunReport(result, { recheck: 'mootant run src', all: true })
  return `${JSON.stringify(report)}\n`
}

/**
 * Builds the report of `mootant run src` of a passing run, as its document
 * formats print it.
 *
 * @returns Report without killed mutants.
 */
function createPassingReport(): RunReport {
  return buildRunReport(createPassingResult(), {
    recheck: 'mootant run src',
    all: false,
  })
}

describe('runMutation', () => {
  let consoleErrorSpy: MockInstance<typeof console.error>
  let consoleInfoSpy: MockInstance<typeof console.info>
  let consoleWarnSpy: MockInstance<typeof console.warn>
  let progress: { [Key in keyof RunProgress]: Mock<RunProgress[Key]> }
  let interrupts: { controller: AbortController; end: Mock<() => boolean> }

  beforeEach(() => {
    let controller = new AbortController()
    interrupts = {
      end: vi.fn(() => controller.signal.aborted),
      controller,
    }
    vi.mocked(watchInterrupts).mockReturnValue({
      signal: controller.signal,
      end: interrupts.end,
    })
    vi.stubEnv('TERM', 'xterm-256color')
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('GITHUB_STEP_SUMMARY', '')
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    progress = {
      output: vi.fn<RunProgress['output']>(() => ''),
      handle: vi.fn<RunProgress['handle']>(),
      finish: vi.fn<RunProgress['finish']>(),
      stop: vi.fn<RunProgress['stop']>(),
    }
    vi.mocked(createRunProgress).mockReturnValue(progress)
  })

  afterEach(() => {
    process.exitCode = undefined
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('passes the options, the built-in adapters and the working directory', async () => {
    vi.mocked(runMutants).mockResolvedValue(createPassingResult())

    await runMutation({
      config: 'mootant.config.ts',
      mutantIds: ['k3m9x2p7q4w8'],
      parallelUnits: true,
      incremental: false,
      preset: 'strict',
      typecheck: false,
      paths: ['src'],
      concurrency: 2,
      format: 'text',
      verbose: true,
      since: 'main',
      threshold: 40,
      cache: false,
      all: false,
      fast: true,
    })

    expect(runMutants).toHaveBeenCalledExactlyOnceWith({
      builtIns: expect.objectContaining({
        vitest: expect.any(Object) as unknown,
      }) as unknown,
      onProgress: expect.any(Function) as unknown,
      signal: interrupts.controller.signal,
      config: 'mootant.config.ts',
      mutantIds: ['k3m9x2p7q4w8'],
      parallelUnits: true,
      cwd: process.cwd(),
      incremental: false,
      preset: 'strict',
      typecheck: false,
      paths: ['src'],
      concurrency: 2,
      since: 'main',
      threshold: 40,
      cache: false,
      fast: true,
    })
    expect(createRunProgress).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ width: Infinity }),
      true,
    )
    expect(Object.keys(getBuiltInAdapters())).toStrictEqual([
      'bun',
      'vitest',
      'jest',
      'mocha',
      'node-test',
    ])
  })

  it('shows the flags in the header and keeps the paths, the configuration and the mode, but not --since, in the hint', async () => {
    let result = createRunResult()
    result.listedIds = [...result.listedIds, 'survivor-twin']
    vi.mocked(runMutants).mockResolvedValue(result)

    await runMutation({
      config: 'my config.ts',
      mutantIds: ['surv'],
      parallelUnits: true,
      incremental: true,
      preset: 'strict',
      since: 'HEAD~1',
      paths: ['src'],
      verbose: false,
      format: 'text',
      threshold: 40,
      all: false,
      fast: true,
    })

    let text = consoleInfoSpy.mock.calls[0]![0] as string

    expect(text.split('\n', 1)[0]).toBe(
      `● mootant run src --config 'my config.ts' --preset strict --since 'HEAD~1' --fast --parallel-units --incremental --threshold 40 --mutant surv  mootant ${version} · vitest 5.0.4`,
    )
    expect(text).toContain('  4:10  comparison-operator  survive\n')
    expect(text.split('\n').at(-1)).toBe(
      "re-check one: mootant run src --config 'my config.ts' --preset strict --fast --parallel-units --incremental --mutant survive",
    )
  })

  it('leaves out the settings the command line does not give', async () => {
    vi.mocked(runMutants).mockResolvedValue(createPassingResult())

    await runMutation({
      verbose: false,
      format: 'text',
      mutantIds: [],
      all: false,
      paths: [],
    })

    expect(Object.keys(vi.mocked(runMutants).mock.calls[0]![0])).toStrictEqual([
      'onProgress',
      'builtIns',
      'signal',
      'mutantIds',
      'paths',
      'cwd',
    ])
  })

  it('hands the events of the run to the progress and ends it before the report', async () => {
    vi.mocked(runMutants).mockImplementation(options => {
      options.onProgress!({ message: 'note', kind: 'note' })
      return Promise.resolve(createPassingResult())
    })

    await runSource({ format: 'json' })

    expect(progress.handle).toHaveBeenCalledExactlyOnceWith({
      message: 'note',
      kind: 'note',
    })
    expect(progress.finish.mock.invocationCallOrder[0]).toBeLessThan(
      consoleInfoSpy.mock.invocationCallOrder[0]!,
    )
    expect(interrupts.end.mock.invocationCallOrder[0]).toBeLessThan(
      progress.finish.mock.invocationCallOrder[0]!,
    )
  })

  it('ends the progress at once on a signal and prints nothing for the interrupted run', async () => {
    let stoppedAtSignal = 0
    vi.mocked(runMutants).mockImplementation(options => {
      interrupts.controller.abort()
      stoppedAtSignal = progress.stop.mock.calls.length
      return Promise.reject(options.signal!.reason as Error)
    })

    await expect(runSource()).resolves.toBeUndefined()

    expect(stoppedAtSignal).toBe(1)
    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(progress.stop).toHaveBeenCalledExactlyOnceWith()
    expect(progress.finish).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('prints no report of a run that ended after a signal', async () => {
    let result = createSarifResult()
    vi.mocked(runMutants).mockImplementation(() => {
      interrupts.controller.abort()
      return Promise.resolve(result)
    })

    await runSource()

    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(writeReportFile).not.toHaveBeenCalled()
  })

  it('prints the diagnostics, then the text report, and leaves the exit code alone', async () => {
    let result = createPassingResult()
    vi.mocked(runMutants).mockResolvedValue(result)

    await runSource()

    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      formatRunTextReport(
        buildRunReport(createPassingResult(), {
          recheck: 'mootant run src',
          all: false,
        }),
        {
          command: 'mootant run src',
          recheck: 'mootant run src',
          style: createTextStyle(),
          verbose: false,
          idLength: 4,
        },
      ),
    )
    expect(consoleWarnSpy.mock.calls).toStrictEqual([
      ['▲ pool "threads" changed to "forks". [config-overridden]'],
      [''],
    ])
    expect(consoleWarnSpy.mock.invocationCallOrder[1]).toBeLessThan(
      consoleInfoSpy.mock.invocationCallOrder[0]!,
    )
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(getRepositoryPath).not.toHaveBeenCalled()
    expect(createGitLocator).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it.each(DOCUMENT_FORMATS)(
    'prints only the $format report, diagnostics included, in $format mode',
    async ({ format, print }) => {
      vi.mocked(runMutants).mockResolvedValue(createPassingResult())

      await runSource({ format })

      expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
        print(createPassingReport()),
      )
      expect(consoleInfoSpy.mock.calls[0]![0]).toContain('config-overridden')
      expect(consoleWarnSpy).not.toHaveBeenCalled()
    },
  )

  it('prints the same agent report with --verbose, which shows what the tests print', async () => {
    vi.mocked(runMutants).mockResolvedValue(createPassingResult())

    await runSource({ format: 'agent', verbose: true })

    expect(createRunProgress).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ width: Infinity }),
      true,
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      formatRunAgentReport(createPassingReport(), {
        recheck: 'mootant run src',
      }),
    )
  })

  it.each(DOCUMENT_FORMATS)(
    'prints what the project writes to stdout in $format mode to stderr',
    async ({ format, print }) => {
      let stdoutWrite = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true)
      let stderrWrite = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true)
      let writeAtReport: unknown = null
      consoleInfoSpy.mockImplementation(() => {
        writeAtReport = process.stdout.write
      })
      vi.mocked(runMutants).mockImplementation(() => {
        process.stdout.write('[dotenv@17.2.3] injecting env (1) from .env\n')
        return Promise.resolve(createPassingResult())
      })

      await runSource({ format })

      expect(stdoutWrite).not.toHaveBeenCalled()
      expect(stderrWrite).toHaveBeenCalledExactlyOnceWith(
        '[dotenv@17.2.3] injecting env (1) from .env\n',
      )
      expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
        print(createPassingReport()),
      )
      expect(writeAtReport).toBe(stdoutWrite)
      expect(process.stdout.write).toBe(stdoutWrite)
    },
  )

  it.each(DOCUMENT_FORMATS)(
    'puts stdout back once a run in $format mode fails',
    async ({ format }) => {
      let stdoutWrite = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true)
      let stderrWrite = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(() => true)
      vi.mocked(runMutants).mockImplementation(async () => {
        await Promise.resolve()
        process.stdout.write('[from globalSetup teardown] console.log\n')
        throw new Error('Tests fail without mutants; fix them first.')
      })

      await runSource({ verbose: true, format })

      expect(stdoutWrite).not.toHaveBeenCalled()
      expect(stderrWrite).toHaveBeenCalledExactlyOnceWith(
        '[from globalSetup teardown] console.log\n',
      )
      expect(process.stdout.write).toBe(stdoutWrite)
      expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
        'Error: Tests fail without mutants; fix them first.',
      )
      expect(process.exitCode).toBe(1)
    },
  )

  it('prints what the project writes to stdout with --format github to stderr, before the report and the annotations', async () => {
    let stdoutWrite = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true)
    let stderrWrite = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true)
    let writeAtReport: unknown = null
    consoleInfoSpy.mockImplementation(() => {
      writeAtReport = process.stdout.write
    })
    vi.mocked(getRepositoryPath).mockResolvedValue('')
    vi.mocked(runMutants).mockImplementation(() => {
      process.stdout.write('::warning::from a plugin\n')
      return Promise.resolve(createRunResult())
    })

    await runSource({ format: 'github' })

    expect(stdoutWrite).not.toHaveBeenCalled()
    expect(stderrWrite).toHaveBeenCalledExactlyOnceWith(
      '::warning::from a plugin\n',
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('\n::warning file=src/cart.ts,'),
    )
    expect(writeAtReport).toBe(stdoutWrite)
    expect(process.stdout.write).toBe(stdoutWrite)
  })

  it('puts stdout back once a run with --format github fails, before the annotation of its error', async () => {
    let stdoutWrite = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true)
    let stderrWrite = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true)
    let writeAtAnnotation: unknown = null
    consoleInfoSpy.mockImplementation(() => {
      writeAtAnnotation = process.stdout.write
    })
    vi.mocked(runMutants).mockImplementation(async () => {
      await Promise.resolve()
      process.stdout.write('[from globalSetup teardown] console.log\n')
      throw new Error('Tests fail without mutants; fix them first.')
    })

    await runSource({ format: 'github' })

    expect(stdoutWrite).not.toHaveBeenCalled()
    expect(stderrWrite).toHaveBeenCalledExactlyOnceWith(
      '[from globalSetup teardown] console.log\n',
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      '::error title=Mootant::Tests fail without mutants; fix them first.',
    )
    expect(writeAtAnnotation).toBe(stdoutWrite)
    expect(process.stdout.write).toBe(stdoutWrite)
    expect(process.exitCode).toBe(1)
  })

  it('leaves what the project writes to stdout there in text mode', async () => {
    let stdoutWrite = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true)
    vi.mocked(runMutants).mockImplementation(() => {
      process.stdout.write('[from vitest.config] console.log at load\n')
      return Promise.resolve(createPassingResult())
    })

    await runSource()

    expect(stdoutWrite).toHaveBeenCalledExactlyOnceWith(
      '[from vitest.config] console.log at load\n',
    )
  })

  it('sets exit code 1 when the run does not pass', async () => {
    vi.mocked(runMutants).mockResolvedValue(createRunResult())

    await runSource({ format: 'json' })

    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(
        slimRunReport(
          buildRunReport(createRunResult(), {
            recheck: 'mootant run src',
            all: false,
          }),
        ),
      ),
    )
    expect(process.exitCode).toBe(1)
  })

  it('lists every mutant in the JSON report with --all', async () => {
    vi.mocked(runMutants).mockResolvedValue(createRunResult())

    await runSource({
      preset: 'strict',
      format: 'json',
      fast: false,
      all: true,
    })

    let report = JSON.parse(
      consoleInfoSpy.mock.calls[0]![0] as string,
    ) as RunReport

    expect(report.mutants).toHaveLength(7)
    expect(report.mutants[2]!.recheck).toBe(
      'mootant run src --preset strict --no-fast --mutant survived0001',
    )
    expect(report.mutants[0]).not.toHaveProperty('before')
  })

  it('prints the full JSON report with --verbose', async () => {
    vi.mocked(runMutants).mockResolvedValue(createRunResult())

    await runSource({ format: 'json', verbose: true })

    let report = JSON.parse(
      consoleInfoSpy.mock.calls[0]![0] as string,
    ) as RunReport

    expect(report).toHaveProperty('mutators')
    expect(report.mutants[0]).toMatchObject({
      recheck: 'mootant run src --mutant survived0001',
      cutStart: 0,
      start: 83,
    })
  })

  it('reports a failed run and sets exit code 1', async () => {
    vi.mocked(runMutants).mockRejectedValue(
      new Error('Unknown mutant id "nope".'),
    )

    await expect(runSource({ mutantIds: ['nope'] })).resolves.toBeUndefined()

    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(progress.finish).toHaveBeenCalledExactlyOnceWith()
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: Unknown mutant id "nope".',
    )
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('shows what the tests wrote when the run fails', async () => {
    progress.output.mockReturnValue('(node) Warning: x\nlog\n')
    vi.mocked(runMutants).mockRejectedValue(
      new Error('Tests fail without mutants; fix them first.'),
    )

    await runSource()

    expect(consoleErrorSpy.mock.calls).toStrictEqual([
      ['Output of the tests:\n(node) Warning: x\nlog\n'],
      ['Error: Tests fail without mutants; fix them first.'],
    ])
  })

  it('writes every report file in order and prints their paths', async () => {
    let result = createPassingResult()
    result.reports = [
      { file: '/repo/out/mootant.json', format: 'json' },
      { file: '/repo/mootant.html', format: 'html' },
    ]
    vi.mocked(runMutants).mockResolvedValue(result)
    vi.mocked(writeReportFile).mockResolvedValue()
    let reports = ['/repo/out/mootant.json', '/repo/mootant.html']

    await runSource({ format: 'json', reports })

    expect(vi.mocked(runMutants).mock.calls[0]![0]).toMatchObject({ reports })
    expect(vi.mocked(writeReportFile).mock.calls).toStrictEqual([
      ['/repo/out/mootant.json', formatFullReport(result)],
      ['/repo/mootant.html', expect.stringMatching(/^<!doctype html>/u)],
    ])
    let [, [, html]] = vi.mocked(writeReportFile).mock.calls as [
      [string, string],
      [string, string],
    ]

    expect(html).toContain('"project":"repo"')
    expect(html).toContain(
      '"command":"mootant run src --report /repo/out/mootant.json --report /repo/mootant.html"',
    )
    expect(consoleErrorSpy.mock.calls).toStrictEqual([
      [
        `json report: ${path.relative(process.cwd(), '/repo/out/mootant.json')}`,
      ],
      [`html report: ${path.relative(process.cwd(), '/repo/mootant.html')}`],
    ])
    expect(getRepositoryPath).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it.each<Partial<RunOptions>>([
    { format: 'text' },
    { format: 'text', verbose: true },
    { format: 'agent' },
    { format: 'github' },
    { format: 'json' },
    { format: 'json', verbose: true, all: true },
  ])(
    'writes the same JSON report with %o, runs the mutants once and prints what a run without it prints',
    async options => {
      vi.mocked(getRepositoryPath).mockResolvedValue('')
      vi.mocked(writeReportFile).mockResolvedValue()
      vi.mocked(runMutants).mockResolvedValue(createRunResult())
      await runSource(options)
      let printed = [consoleInfoSpy, consoleWarnSpy, consoleErrorSpy].map(
        spy => [...spy.mock.calls] as unknown[][],
      )
      let { exitCode } = process
      consoleErrorSpy.mockClear()
      consoleInfoSpy.mockClear()
      consoleWarnSpy.mockClear()
      vi.mocked(runMutants).mockClear()
      process.exitCode = undefined
      let file = path.resolve('mootant.json')
      vi.mocked(runMutants).mockResolvedValue({
        ...createRunResult(),
        reports: [{ format: 'json', file }],
      })

      await runSource({ ...options, reports: ['mootant.json'] })

      expect(runMutants).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ reports: ['mootant.json'] }),
      )
      expect(writeReportFile).toHaveBeenCalledExactlyOnceWith(
        file,
        formatFullReport(createRunResult()),
      )
      expect([
        consoleInfoSpy.mock.calls,
        consoleWarnSpy.mock.calls,
        consoleErrorSpy.mock.calls,
      ]).toStrictEqual([
        printed[0],
        printed[1],
        [...printed[2]!, ['json report: mootant.json']],
      ])
      expect(process.exitCode).toBe(exitCode)
    },
  )

  it('writes a report into a folder that does not exist yet when the score is below the threshold, and exits with 1', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-report-'))
    let file = path.join(directory, 'missing', 'folder', 'mootant.json')
    try {
      vi.mocked(writeReportFile).mockReset()
      let result = {
        ...createPassingResult(),
        reports: [{ format: 'json' as const, file }],
        threshold: 100,
      }
      vi.mocked(runMutants).mockResolvedValue(result)

      await runSource({ reports: [file], threshold: 100 })

      await expect(readFile(file, 'utf8')).resolves.toBe(
        formatFullReport(result),
      )
      expect(process.exitCode).toBe(1)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('fails when a report cannot be written, and still writes the next one', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-report-'))
    let blocked = path.join(directory, 'file', 'mootant.html')
    let file = path.join(directory, 'mootant.json')
    try {
      await writeFile(path.join(directory, 'file'), '')
      vi.mocked(writeReportFile).mockReset()
      vi.mocked(runMutants).mockResolvedValue({
        ...createPassingResult(),
        reports: [
          { format: 'html', file: blocked },
          { format: 'json', file },
        ],
      })

      await runSource({ reports: [blocked, file] })

      expect(consoleErrorSpy.mock.calls).toStrictEqual([
        [
          expect.stringMatching(
            new RegExp(
              `^Error: The HTML report could not be written to ${RegExp.escape(blocked)}: E`,
              'u',
            ),
          ),
        ],
        [`json report: ${path.relative(process.cwd(), file)}`],
      ])
      await expect(readFile(file, 'utf8')).resolves.toBe(
        formatFullReport(createPassingResult()),
      )
      expect(process.exitCode).toBe(1)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('prints the text report, then the annotations, and adds the job summary with --format github', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-summary-'))
    let summary = path.join(directory, 'summary.md')
    try {
      await writeFile(summary, '# Tests\n')
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary)
      vi.mocked(getRepositoryPath).mockResolvedValue('packages/app')
      let result = createRunResult()
      vi.mocked(runMutants).mockResolvedValue(result)

      await runSource({ since: 'origin/main', format: 'github' })

      expect(createGitLocator).toHaveBeenNthCalledWith(1, result.files)

      let report = buildRunReport(createRunResult(), {
        recheck: 'mootant run src',
        all: false,
      })
      let text = formatRunTextReport(report, {
        command: 'mootant run src --since origin/main',
        recheck: 'mootant run src',
        style: createTextStyle(),
        verbose: false,
        idLength: 4,
      })

      expect(getRepositoryPath).toHaveBeenCalledExactlyOnceWith('/repo')
      expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
        `${text}\n\n${formatGithubAnnotations(report, 'packages/app', createGitLocator(result.files)).join('\n')}`,
      )
      expect(consoleInfoSpy.mock.calls[0]![0]).toContain(
        '::warning file=packages/app/src/cart.ts,line=4,col=10,',
      )
      expect(consoleWarnSpy.mock.calls).toStrictEqual([
        ['▲ pool "threads" changed to "forks". [config-overridden]'],
        [''],
      ])
      await expect(readFile(summary, 'utf8')).resolves.toBe(
        `# Tests\n${formatGithubSummary(report, 'mootant run src --since origin/main')}`,
      )
      expect(process.exitCode).toBe(1)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each([undefined, ''])(
    'prints the text report alone with --format github when there is nothing to annotate, and adds no job summary when GITHUB_STEP_SUMMARY is %j',
    async variable => {
      vi.stubEnv('GITHUB_STEP_SUMMARY', variable)
      vi.mocked(getRepositoryPath).mockResolvedValue('')
      let result = createPassingResult()
      result.results[2]!.status = 'Killed'
      result.results[4]!.status = 'Killed'
      vi.mocked(runMutants).mockResolvedValue(result)

      await runSource({ format: 'github' })

      let report = buildRunReport(result, {
        recheck: 'mootant run src',
        all: false,
      })

      expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
        formatRunTextReport(report, {
          command: 'mootant run src',
          recheck: 'mootant run src',
          style: createTextStyle(),
          verbose: false,
          idLength: 4,
        }),
      )
      expect(formatGithubSummary).not.toHaveBeenCalled()
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(process.exitCode).toBeUndefined()
    },
  )

  it('warns when the job summary cannot be written and keeps the exit code of the text report', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-summary-'))
    let file = path.join(directory, 'missing', 'summary.md')
    try {
      vi.stubEnv('GITHUB_STEP_SUMMARY', file)
      vi.mocked(getRepositoryPath).mockResolvedValue('')
      vi.mocked(runMutants).mockResolvedValue(createPassingResult())

      await runSource({ format: 'github' })

      expect(consoleWarnSpy).toHaveBeenLastCalledWith(
        expect.stringMatching(
          new RegExp(
            `^▲ The job summary could not be written to ${RegExp.escape(file)}: ENOENT`,
            'u',
          ),
        ),
      )
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(process.exitCode).toBeUndefined()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('prints the error of a run that fails with --format github as an annotation as well', async () => {
    vi.mocked(runMutants).mockRejectedValue(
      new Error('Unknown mutant id "nope".\nRun mootant list.'),
    )

    await runSource({ mutantIds: ['nope'], format: 'github' })

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: Unknown mutant id "nope".\nRun mootant list.',
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      '::error title=Mootant::Unknown mutant id "nope".%0ARun mootant list.',
    )
    expect(getRepositoryPath).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('prints a failure that is not an error object by its text', async () => {
    vi.mocked(runMutants).mockRejectedValue('The adapter stopped.')

    await runSource({ format: 'github' })

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: The adapter stopped.',
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      '::error title=Mootant::The adapter stopped.',
    )
    expect(process.exitCode).toBe(1)
  })

  it('writes the SARIF report and prints its path', async () => {
    let file = path.resolve('reports/mootant.sarif')
    vi.mocked(getRepositoryPath).mockResolvedValue('packages/app')
    let result = createRunResult()
    result.reports = [{ format: 'sarif', file }]
    vi.mocked(runMutants).mockResolvedValue(result)
    vi.mocked(writeReportFile).mockResolvedValue()

    await runSource({ reports: ['reports/mootant.sarif'], format: 'json' })

    let report = buildRunReport(createRunResult(), {
      recheck: 'mootant run src',
      all: false,
    })

    expect(getRepositoryPath).toHaveBeenCalledExactlyOnceWith('/repo')
    expect(writeReportFile).toHaveBeenCalledExactlyOnceWith(
      file,
      formatSarifReport(report, 'packages/app', createGitLocator(result.files))
        .text,
    )
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      `sarif report: ${path.relative(process.cwd(), file)}`,
    )
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(slimRunReport(report)),
    )
    expect(process.exitCode).toBe(1)
  })

  it('writes the reports where their paths pointed as the run started, and prints their paths from there, though the project changes the working directory', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-paths-'))
    let folder = path.basename(directory)
    let summary = path.join(directory, folder, 'mootant.md')
    let cwd = vi.spyOn(process, 'cwd').mockReturnValue(directory)
    try {
      await mkdir(path.dirname(summary))
      vi.stubEnv('GITHUB_STEP_SUMMARY', path.join(folder, 'mootant.md'))
      vi.mocked(getRepositoryPath).mockResolvedValue('')
      vi.mocked(writeReportFile).mockResolvedValue()
      vi.mocked(runMutants).mockImplementation(() => {
        cwd.mockReturnValue(path.join(directory, 'packages/app'))
        return Promise.resolve({
          ...createPassingResult(),
          reports: [
            { file: path.join(directory, 'mootant.sarif'), format: 'sarif' },
            { file: path.join(directory, 'out/mootant.html'), format: 'html' },
          ],
        })
      })

      await runSource({
        reports: ['mootant.sarif', 'out/mootant.html'],
        format: 'github',
      })

      expect(vi.mocked(runMutants).mock.calls[0]![0]).toMatchObject({
        reports: ['mootant.sarif', 'out/mootant.html'],
        cwd: directory,
      })
      expect(getRepositoryPath).toHaveBeenCalledExactlyOnceWith('/repo')
      expect(writeReportFile).toHaveBeenCalledWith(
        path.join(directory, 'mootant.sarif'),
        expect.any(String),
      )
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'sarif report: mootant.sarif',
      )
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        `html report: ${path.join('out', 'mootant.html')}`,
      )
      await expect(readFile(summary, 'utf8')).resolves.toMatch(
        /^\n### Mootant: passed/u,
      )
    } finally {
      cwd.mockRestore()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('tells how many results the SARIF report leaves out', async () => {
    vi.mocked(getRepositoryPath).mockResolvedValue('')
    vi.mocked(runMutants).mockResolvedValue(createSarifResult())
    vi.mocked(writeReportFile).mockResolvedValue()
    vi.mocked(formatSarifReport).mockReturnValueOnce({ text: '{}', omitted: 2 })

    await runSource({ reports: ['mootant.sarif'] })

    expect(consoleErrorSpy.mock.calls).toStrictEqual([
      [`sarif report: mootant.sarif`],
      [
        'The SARIF report leaves out 2 more results, past the most GitHub shows.',
      ],
    ])
    expect(process.exitCode).toBeUndefined()
  })

  it('fails when the SARIF report cannot be written, and counts no results it left out', async () => {
    vi.mocked(getRepositoryPath).mockResolvedValue('')
    vi.mocked(runMutants).mockResolvedValue(createSarifResult())
    vi.mocked(writeReportFile).mockRejectedValue(new Error('EACCES'))
    vi.mocked(formatSarifReport).mockReturnValueOnce({ text: '{}', omitted: 2 })

    await runSource({ reports: ['mootant.sarif'] })

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      `Error: The SARIF report could not be written to ${path.resolve('mootant.sarif')}: EACCES`,
    )
    expect(process.exitCode).toBe(1)
  })

  it('lists the files with the lowest scores in a terminal', async () => {
    let tty = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY')
    Object.defineProperty(process.stdout, 'isTTY', {
      configurable: true,
      value: true,
    })
    try {
      vi.mocked(runMutants).mockResolvedValue(createPassingResult())

      await runSource()

      expect(getFileScores(createPassingResult())).toHaveLength(1)
      expect(consoleInfoSpy.mock.calls[0]![0]).toContain(
        'files 1 below 100%\n  src/cart.ts   ',
      )
    } finally {
      if (tty) {
        Object.defineProperty(process.stdout, 'isTTY', tty)
      } else {
        delete (process.stdout as { isTTY?: boolean }).isTTY
      }
    }
  })

  it('hands the options and the functions that list and run the mutants to the page with --ui, and runs nothing itself', async () => {
    vi.mocked(startUi).mockResolvedValue()

    await expect(
      runSource({ since: 'main', ui: true }),
    ).resolves.toBeUndefined()

    expect(startUi).toHaveBeenCalledExactlyOnceWith(
      {
        paths: ['src'],
        verbose: false,
        format: 'text',
        mutantIds: [],
        since: 'main',
        all: false,
        ui: true,
      },
      expect.any(Function),
      expect.any(Function),
    )
    expect(runMutants).not.toHaveBeenCalled()
    expect(watchInterrupts).not.toHaveBeenCalled()
    expect(createRunProgress).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('lists every file of the paths for the page with the skipped candidates, starting no test run and printing nothing', async () => {
    let { list } = await startPage({
      mutantIds: ['survived0001'],
      parallelUnits: true,
      since: 'main',
      verbose: true,
      all: true,
    })
    let result = createPassingResult()
    vi.mocked(runMutants).mockResolvedValue(result)

    await expect(list()).resolves.toBe(result)
    expect(runMutants).toHaveBeenCalledExactlyOnceWith({
      builtIns: expect.objectContaining({
        vitest: expect.any(Object) as unknown,
      }) as unknown,
      parallelUnits: true,
      cwd: process.cwd(),
      paths: ['src'],
      since: 'main',
      mutantIds: [],
      skipped: true,
      reports: [],
      list: true,
    })
    expect(watchInterrupts).not.toHaveBeenCalled()
    expect(createRunProgress).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
  })

  it('runs once without the page with --no-ui and keeps the flag from the core', async () => {
    vi.mocked(runMutants).mockResolvedValue(createPassingResult())

    await runSource({ ui: false })

    let [options] = vi.mocked(runMutants).mock.calls[0]!

    expect(startUi).not.toHaveBeenCalled()
    expect(options).toStrictEqual({
      builtIns: expect.objectContaining({
        vitest: expect.any(Object) as unknown,
      }) as unknown,
      onProgress: expect.any(Function) as unknown,
      signal: interrupts.controller.signal,
      cwd: process.cwd(),
      paths: ['src'],
      mutantIds: [],
    })
    expect(options.signal).toBe(interrupts.controller.signal)
  })

  it('runs what the page asks over the options, stopped by the controller of the page, lists the skipped candidates and asks for no report file', async () => {
    let run = await startLive({ since: 'main' })
    let live = createLive()
    vi.mocked(runMutants).mockResolvedValue(createPassingResult())

    await run({ mutantIds: ['survived0001'], since: undefined }, live)

    let [options] = vi.mocked(runMutants).mock.calls[0]!

    expect(options).toStrictEqual({
      builtIns: expect.objectContaining({
        vitest: expect.any(Object) as unknown,
      }) as unknown,
      onProgress: expect.any(Function) as unknown,
      signal: live.controller.signal,
      mutantIds: ['survived0001'],
      cwd: process.cwd(),
      since: undefined,
      paths: ['src'],
      skipped: true,
      reports: [],
    })
    expect(options.signal).toBe(live.controller.signal)
    expect(live.controller.signal.aborted).toBe(false)
  })

  it('hands the events of a run of the page to the terminal and to the page', async () => {
    let run = await startLive()
    let live = createLive()
    vi.mocked(runMutants).mockImplementation(options => {
      options.onProgress!({ message: 'note', kind: 'note' })
      return Promise.resolve(createPassingResult())
    })

    await run({}, live)

    expect(progress.handle).toHaveBeenCalledExactlyOnceWith({
      message: 'note',
      kind: 'note',
    })
    expect(live.onProgress).toHaveBeenCalledExactlyOnceWith({
      message: 'note',
      kind: 'note',
    })
  })

  it.each([
    {
      header: / mootant run src {2,}mootant \S+ · vitest 5\.0\.4$/u,
      options: {},
      scope: {},
    },
    {
      header: / mootant run src\/a\.ts {2,}mootant \S+ · vitest 5\.0\.4$/u,
      scope: { paths: ['src/a.ts'], mutantIds: [] },
      options: { mutantIds: ['survived0001'] },
    },
    {
      header:
        / mootant run src --mutant survived0001 {2,}mootant \S+ · vitest 5\.0\.4$/u,
      scope: { mutantIds: ['survived0001'], since: undefined },
      options: { since: 'main' },
    },
  ])(
    'prints a run of the page as $header and hands its result to the page',
    async ({ options, header, scope }) => {
      let run = await startLive(options)
      let result = createPassingResult()
      vi.mocked(runMutants).mockResolvedValue(result)

      await expect(run(scope, createLive())).resolves.toStrictEqual({
        kind: 'done',
        result,
      })
      expect(
        (consoleInfoSpy.mock.calls[0]![0] as string).split('\n', 1)[0],
      ).toMatch(header)
      expect(writeReportFile).not.toHaveBeenCalled()
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(process.exitCode).toBeUndefined()
    },
  )

  it('aborts a run of the page on a signal of its watch and ends it as stopped without a word', async () => {
    let run = await startLive()
    let live = createLive()
    vi.mocked(runMutants).mockImplementation(options => {
      interrupts.controller.abort()
      return Promise.reject(options.signal!.reason as Error)
    })

    await expect(run({}, live)).resolves.toStrictEqual({ kind: 'stopped' })
    expect(live.controller.signal.aborted).toBe(true)
    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(progress.stop).toHaveBeenCalledExactlyOnceWith()
    expect(progress.finish).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('ends a run of the page that its watch ended after the core returned as stopped', async () => {
    let run = await startLive()
    let result = createSarifResult()
    vi.mocked(runMutants).mockImplementation(() => {
      interrupts.controller.abort()
      return Promise.resolve(result)
    })

    await expect(run({}, createLive())).resolves.toStrictEqual({
      kind: 'stopped',
    })
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(writeReportFile).not.toHaveBeenCalled()
  })

  it('prints only that a run the page stopped was stopped and keeps the exit code', async () => {
    let run = await startLive()
    let live = createLive()
    progress.output.mockReturnValue('log\n')
    vi.mocked(runMutants).mockImplementation(options => {
      live.controller.abort()
      return Promise.reject(options.signal!.reason as Error)
    })

    await expect(run({}, live)).resolves.toStrictEqual({ kind: 'stopped' })
    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(progress.stop).toHaveBeenCalledExactlyOnceWith()
    expect(progress.finish).toHaveBeenCalledExactlyOnceWith()
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'The run was stopped.',
    )
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('ends a run the page stopped as stopped even when the core returned its result, with no report and no exit code', async () => {
    let run = await startLive({ threshold: 100 })
    let live = createLive()
    let result = createSarifResult()
    vi.mocked(runMutants).mockImplementation(() => {
      live.controller.abort()
      return Promise.resolve(result)
    })

    await expect(run({}, live)).resolves.toStrictEqual({ kind: 'stopped' })
    expect(progress.finish).toHaveBeenCalledExactlyOnceWith()
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'The run was stopped.',
    )
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(writeReportFile).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('ends a run of the page that fails with its message and exit code 1', async () => {
    let run = await startLive()
    vi.mocked(runMutants).mockRejectedValue(
      new Error('Tests fail without mutants; fix them first.'),
    )

    await expect(run({}, createLive())).resolves.toStrictEqual({
      message: 'Tests fail without mutants; fix them first.',
      kind: 'failed',
    })
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: Tests fail without mutants; fix them first.',
    )
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('reports an error other than the stop of the page as a failure, even after a stop', async () => {
    let run = await startLive()
    let live = createLive()
    vi.mocked(runMutants).mockImplementation(() => {
      live.controller.abort()
      return Promise.reject(new Error('Vitest could not close its pool.'))
    })

    await expect(run({}, live)).resolves.toStrictEqual({
      message: 'Vitest could not close its pool.',
      kind: 'failed',
    })
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: Vitest could not close its pool.',
    )
    expect(process.exitCode).toBe(1)
  })

  it('reports a page that cannot be served and sets exit code 1', async () => {
    vi.mocked(startUi).mockRejectedValue(
      new Error('listen EPERM: operation not permitted 127.0.0.1'),
    )

    await expect(runSource({ ui: true })).resolves.toBeUndefined()

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: listen EPERM: operation not permitted 127.0.0.1',
    )
    expect(runMutants).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })
})
