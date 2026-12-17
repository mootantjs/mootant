import type { MockInstance, Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import type { RunProgress } from '../../cli/create-run-progress'
import type { RunReport } from '../../types/report/run-report'
import type { RunOptions } from '../../cli/parse-arguments'
import type { LiveRun } from '../../types/cli/live-run'

import { formatRunAgentReport } from '../../cli/report/format-run-agent-report'
import { formatRunTextReport } from '../../cli/report/format-run-text-report'
import { getBuiltInAdapters } from '../../cli/get-built-in-adapters'
import { buildRunReport } from '../../cli/report/build-run-report'
import { writeHtmlReport } from '../../cli/html/write-html-report'
import { createRunProgress } from '../../cli/create-run-progress'
import { slimRunReport } from '../../cli/report/slim-run-report'
import { getFileScores } from '../../cli/report/get-file-scores'
import { createTextStyle } from '../helpers/create-text-style'
import { createRunResult } from '../helpers/create-run-result'
import { watchInterrupts } from '../../cli/watch-interrupts'
import { runMutation } from '../../cli/run-mutation'
import { runMutants } from '../../core/run-mutants'
import { startUi } from '../../cli/ui/start-ui'

vi.mock(import('../../core/run-mutants'))
vi.mock(import('../../cli/html/write-html-report'))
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
    vi.stubEnv('NO_COLOR', '1')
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
      "● mootant run src --config 'my config.ts' --preset strict --since 'HEAD~1' --fast --parallel-units --incremental --threshold 40 --mutant surv  vitest 5.0.4",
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
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
    vi.mocked(runMutants).mockImplementation(() => {
      interrupts.controller.abort()
      return Promise.resolve(result)
    })

    await runSource()

    expect(interrupts.end).toHaveBeenCalledExactlyOnceWith()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(writeHtmlReport).not.toHaveBeenCalled()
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

  it('writes the HTML report and prints its path', async () => {
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
    vi.mocked(runMutants).mockResolvedValue(result)
    vi.mocked(writeHtmlReport).mockResolvedValue()

    await runSource({ format: 'json', html: true })

    expect(vi.mocked(runMutants).mock.calls[0]![0]).toMatchObject({
      html: true,
    })
    expect(writeHtmlReport).toHaveBeenCalledExactlyOnceWith(
      '/repo/.mootant/report.html',
      expect.stringMatching(/^<!doctype html>/u),
    )
    let [, html] = vi.mocked(writeHtmlReport).mock.calls[0]!

    expect(html).toContain('"project":"repo"')
    expect(html).toContain('"command":"mootant run src --html"')
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      `html report: ${path.relative(process.cwd(), '/repo/.mootant/report.html')}`,
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('fails when the HTML report cannot be written', async () => {
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
    vi.mocked(runMutants).mockResolvedValue(result)
    vi.mocked(writeHtmlReport).mockRejectedValue(new Error('EACCES'))

    await runSource()

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'Error: The HTML report could not be written to /repo/.mootant/report.html: EACCES',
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

  it('runs what the page asks over the options, stopped by the controller of the page, and lists the skipped candidates', async () => {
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
      header: / mootant run src {2,}vitest 5\.0\.4$/u,
      options: {},
      scope: {},
    },
    {
      header: / mootant run src\/a\.ts {2,}vitest 5\.0\.4$/u,
      scope: { paths: ['src/a.ts'], mutantIds: [] },
      options: { mutantIds: ['survived0001'] },
    },
    {
      header: / mootant run src --mutant survived0001 {2,}vitest 5\.0\.4$/u,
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
      expect(writeHtmlReport).not.toHaveBeenCalled()
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(process.exitCode).toBeUndefined()
    },
  )

  it('writes the HTML report of a run of the page alone, with its own command lines', async () => {
    let run = await startLive({ html: true })
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
    vi.mocked(runMutants).mockResolvedValue(result)
    vi.mocked(writeHtmlReport).mockResolvedValue()

    await expect(
      run({ paths: ['src/a.ts'], mutantIds: [] }, createLive()),
    ).resolves.toStrictEqual({ kind: 'done', result })
    let [file, page] = vi.mocked(writeHtmlReport).mock.calls[0]!

    expect(file).toBe('/repo/.mootant/report.html')
    expect(page).toContain('"command":"mootant run src/a.ts --html"')
    expect(page).toContain('"recheck":"mootant run src/a.ts"')
    expect(page).not.toContain('live-data')
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      `html report: ${path.relative(process.cwd(), '/repo/.mootant/report.html')}`,
    )
  })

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
    let run = await startLive({ html: true })
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
    vi.mocked(runMutants).mockImplementation(() => {
      interrupts.controller.abort()
      return Promise.resolve(result)
    })

    await expect(run({}, createLive())).resolves.toStrictEqual({
      kind: 'stopped',
    })
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleInfoSpy).not.toHaveBeenCalled()
    expect(writeHtmlReport).not.toHaveBeenCalled()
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
    let run = await startLive({ threshold: 100, html: true })
    let live = createLive()
    let result = createPassingResult()
    result.html = '/repo/.mootant/report.html'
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
    expect(writeHtmlReport).not.toHaveBeenCalled()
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
