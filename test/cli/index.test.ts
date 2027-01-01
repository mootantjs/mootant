import type { MockInstance } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { realpath, readFile, mkdtemp, rm } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { SlimRunReportMutant } from '../../types/report/slim-run-report'
import type { SlimListReport } from '../../types/report/slim-list-report'
import type { ListReport } from '../../types/report/list-report'
import type { RunReport } from '../../types/report/run-report'

import expectedStrictSkipped from '../fixtures/list/expected-skipped-strict.json'
import expectedStrictReport from '../fixtures/list/expected-mutants-strict.json'
import { getShortIdLength } from '../../cli/report/get-short-id-length'
import { getSourceBlocks } from '../../core/parser/get-source-blocks'
import expectedSkipped from '../fixtures/list/expected-skipped.json'
import expectedReport from '../fixtures/list/expected-mutants.json'
import { slimListReport } from '../../cli/report/slim-list-report'
import { parseFile } from '../../core/parser/parse-file'
import { buildPreload } from '../helpers/build-preload'
import { writePackage } from '../helpers/write-package'
import { applyMutant } from '../helpers/apply-mutant'
import { version } from '../../package.json'

/**
 * Path of the built node:test preload, set by the test that runs mutants.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../adapters/node-test/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

/**
 * Files of a node:test project whose test leaves the boundary of a comparison
 * unchecked, so one mutant survives.
 */
const PRICE_FILES = {
  'test/price.test.js': `import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isFree } from '../src/price.js'

test('waives delivery on large orders only', () => {
  assert.equal(isFree(200), true)
  assert.equal(isFree(99), false)
})
`,
  'src/price.js': `export function isFree(price) {
  return price >= 100
}
`,
}

/**
 * Spaces between the location and the mutator of a printed mutant.
 */
const FIELD_GAP = /\s+/u

/**
 * Fields that the oracle leaves out: the version of mootant and the hash of the
 * configuration.
 */
let unlisted = {
  configHash: expect.stringMatching(/^[\da-f]{64}$/u) as string,
  mootantVersion: version,
}

/**
 * The oracle's report of the fixture with the `recommended` preset, plus the
 * fields it leaves out.
 */
let expected = { ...expectedReport, ...unlisted } as ListReport

/**
 * The oracle's report of the fixture with the `strict` preset, plus the fields
 * it leaves out.
 */
let expectedStrict = { ...expectedStrictReport, ...unlisted } as ListReport

/**
 * Files of the oracle's report with the `recommended` preset, in its order.
 */
let expectedFiles = expected.files.map(listed => listed.file)

/**
 * Mutants of the oracle's report with the `recommended` preset as the text and
 * agent formats print them: by file in the order of the report, then by the
 * line and column of the focus when a mutant has one, else of the mutant.
 */
let expectedShown = expected.mutants.toSorted((left, right) => {
  let leftPosition = left.focus ?? left
  let rightPosition = right.focus ?? right
  return (
    expectedFiles.indexOf(left.file) - expectedFiles.indexOf(right.file) ||
    leftPosition.line - rightPosition.line ||
    leftPosition.column - rightPosition.column
  )
})

describe('run', () => {
  let originalArgv: string[]
  let originalExitCode: typeof process.exitCode

  let consoleInfoSpy: MockInstance<typeof console.info>
  let consoleWarnSpy: MockInstance<typeof console.warn>
  let consoleErrorSpy: MockInstance<typeof console.error>
  let processExitSpy: MockInstance<typeof process.exit>

  /**
   * Run the CLI as if it was started with the given arguments. After
   * `vi.resetModules()` the import loads the entry again, with the mocks of the
   * test.
   *
   * @param argv - Arguments after the executable name.
   * @returns Promise of the command.
   */
  async function runCli(...argv: string[]): Promise<void> {
    process.argv = ['node', 'mootant', ...argv]
    let { run } = await import('../../cli/index')
    return run()
  }

  /**
   * Creates the node:test project of `PRICE_FILES` and makes it the working
   * directory.
   *
   * @returns A function that runs a command line of mootant there, such as
   *   `mootant run src`, and gives what it printed, and a function that removes
   *   the project.
   */
  async function createProject(): Promise<{
    print(command: string): Promise<string>
    remove(): Promise<void>
  }> {
    let root = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-price-')),
    )
    let built = await buildPreload('node-test')
    preload.path = built.path
    vi.spyOn(process, 'cwd').mockReturnValue(root)
    vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    await writePackage(
      root,
      { scripts: { test: 'node --test' }, type: 'module', private: true },
      PRICE_FILES,
    )

    /**
     * Files modified in the millisecond a run starts count as changed during
     * it, and their verdicts are not cached.
     */
    await setTimeout(5)
    return {
      async print(command) {
        consoleInfoSpy.mockClear()
        await runCli(...command.split(' ').slice(1))
        return consoleInfoSpy.mock.calls[0]![0] as string
      },
      async remove() {
        await built.remove()
        await rm(root, { recursive: true, force: true })
      },
    }
  }

  beforeEach(() => {
    originalArgv = process.argv
    originalExitCode = process.exitCode
    process.exitCode = undefined
    vi.stubEnv('TERM', 'xterm-256color')
    vi.stubEnv('NO_COLOR', '1')

    consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    /**
     * The real `process.exit` never returns.
     */
    processExitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit')
    })
  })

  afterEach(() => {
    process.argv = originalArgv
    process.exitCode = originalExitCode
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each([
    { given: 'no arguments', argv: [] },
    { argv: ['--help'], given: '--help' },
  ])('prints the help text for $given', async ({ argv }) => {
    await runCli(...argv)

    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Usage:\n  $ mootant <command> [options]'),
    )
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(processExitSpy).not.toHaveBeenCalled()
  })

  it('prints the version from package.json', async () => {
    await runCli('--version')

    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(
      `mootant/${version} ${process.platform}-${process.arch} node-${process.version}`,
    )
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(processExitSpy).not.toHaveBeenCalled()
  })

  it('reports an invalid argument and sets exit code 1', async () => {
    await expect(runCli('--bogus')).resolves.toBeUndefined()

    expect(process.exitCode).toBe(1)
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Error: .*'--bogus'/u),
    )
    expect(consoleInfoSpy).not.toHaveBeenCalled()
  })

  describe('with the commands mocked', () => {
    let runMutation = vi.fn(() => Promise.resolve())
    let runList = vi.fn(() => Promise.resolve())
    let loaded: string[]

    beforeEach(() => {
      loaded = []
      vi.doMock(import('../../cli/run-mutation'), () => {
        loaded.push('run')
        return { runMutation }
      })
      vi.doMock(import('../../cli/run-list'), () => {
        loaded.push('list')
        return { runList }
      })
      vi.resetModules()
    })

    afterEach(() => {
      runMutation.mockClear()
      runList.mockClear()
      vi.doUnmock('../../cli/run-mutation')
      vi.doUnmock('../../cli/run-list')
      vi.resetModules()
    })

    it('delegates the list command with the parsed options', async () => {
      await runCli('list', 'src', '--json', '--skipped')

      expect(runList).toHaveBeenCalledExactlyOnceWith({
        paths: ['src'],
        verbose: false,
        format: 'json',
        skipped: true,
      })
      expect(consoleInfoSpy).not.toHaveBeenCalled()
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(processExitSpy).not.toHaveBeenCalled()
    })

    it('delegates the run command with the parsed options', async () => {
      await runCli('run', 'src', '--mutant', 'k3m9x2p7q4w8', '--json')

      expect(runMutation).toHaveBeenCalledExactlyOnceWith({
        mutantIds: ['k3m9x2p7q4w8'],
        verbose: false,
        paths: ['src'],
        format: 'json',
        all: false,
      })
      expect(runList).not.toHaveBeenCalled()
      expect(consoleInfoSpy).not.toHaveBeenCalled()
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(processExitSpy).not.toHaveBeenCalled()
    })

    it.each([
      { given: 'the help text', argv: ['--help'], loads: [] },
      { given: 'the version', argv: ['--version'], loads: [] },
      { given: 'an invalid argument', argv: ['--bogus'], loads: [] },
      { given: 'the list command', argv: ['list', 'src'], loads: ['list'] },
      { given: 'the run command', loads: ['run'], argv: ['run'] },
    ])('loads only the code that $given needs', async ({ loads, argv }) => {
      await runCli(...argv)

      expect(loaded).toStrictEqual(loads)
    })
  })

  it('lists the fixture exactly as expected-mutants.json', async () => {
    await runCli('list', 'test/fixtures/list/source', '--json', '--verbose')

    let report = JSON.parse(
      consoleInfoSpy.mock.calls[0]![0] as string,
    ) as unknown
    expect(report).toStrictEqual(expected)
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(expect.any(String))
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('prints the slim form of expected-mutants.json without --verbose', async () => {
    await runCli('list', 'test/fixtures/list/source', '--json')

    let report = JSON.parse(
      consoleInfoSpy.mock.calls[0]![0] as string,
    ) as SlimListReport
    expect(report).toStrictEqual(slimListReport(expected))
    let marked = expected.mutants.map(({ cutStart, cutEnd, before, after }) => {
      let start = cutStart > 0 ? '…' : ''
      let end = cutEnd > 0 ? '…' : ''
      return [before, after].map(lines =>
        `${start}${lines.join('\n')}${end}`.split('\n'),
      )
    })
    expect(
      report.mutants.map(({ before, after }) => [before, after]),
    ).toStrictEqual(marked)
    let sources = new Map(
      await Promise.all(
        expected.files.map(
          async ({ file }) =>
            [file, (await readFile(file, 'utf8')).split('\n')] as const,
        ),
      ),
    )
    expect(
      report.mutants.filter((mutant, index) => {
        let { cutStart, before } = expected.mutants[index]!
        let line = sources.get(mutant.file)![mutant.line - 1]!
        return line.slice(cutStart, cutStart + before[0]!.length) !== before[0]
      }),
    ).toStrictEqual([])
    expect(process.exitCode).toBeUndefined()
  })

  it('lists the fixture with the strict preset exactly as expected-mutants-strict.json', async () => {
    await runCli(
      'list',
      'test/fixtures/list/source',
      '--json',
      '--verbose',
      '--preset',
      'strict',
    )

    let report = JSON.parse(
      consoleInfoSpy.mock.calls[0]![0] as string,
    ) as unknown
    expect(report).toStrictEqual(expectedStrict)
    expect(consoleInfoSpy).toHaveBeenCalledExactlyOnceWith(expect.any(String))
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBeUndefined()
  })

  it('keeps every script block of each fixture file parseable with each mutant applied', async () => {
    let sources = new Map(
      await Promise.all(
        expected.files.map(
          async ({ file }) => [file, await readFile(file, 'utf8')] as const,
        ),
      ),
    )
    let mutants = [...expected.mutants, ...expectedStrict.mutants]

    let outcomes = mutants.map(mutant => {
      let source = sources.get(mutant.file)!
      let blocks = getSourceBlocks(mutant.file, applyMutant(source, mutant))
      return {
        parsed: blocks.map(
          block => parseFile(mutant.file, block.text, block).kind,
        ),
        original: source.slice(mutant.start, mutant.end),
        id: mutant.id,
      }
    })
    expect(outcomes).toStrictEqual(
      mutants.map(mutant => ({
        parsed: getSourceBlocks(mutant.file, sources.get(mutant.file)!).map(
          () => 'parsed',
        ),
        original: mutant.original,
        id: mutant.id,
      })),
    )
  })

  it('prints the same mutants in the text format, by the position each one shows', async () => {
    await runCli('list', 'test/fixtures/list/source')

    let text = consoleInfoSpy.mock.calls[0]![0] as string
    let [, summary = '', ...groups] = text.split('\n\n')
    let body = groups.join('\n\n')
    let length = getShortIdLength(expected.mutants.map(mutant => mutant.id))
    let file = ''
    let printed: string[] = []
    for (let line of body.split('\n')) {
      if (line.startsWith('  ')) {
        let [location, mutator] = line.trim().split(FIELD_GAP, 2)
        printed.push(`${file}:${location} ${mutator} ${line}`)
      } else if (line !== '') {
        file = line
      }
    }
    expect(printed.map(row => row.split(' ', 2).join(' '))).toStrictEqual(
      expectedShown.map(mutant => {
        let { column, line } = mutant.focus ?? mutant
        return `${mutant.file}:${line}:${column} ${mutant.mutator}`
      }),
    )
    expect(
      printed.every((row, index) =>
        row.includes(`  ${expectedShown[index]!.id.slice(0, length)}`),
      ),
    ).toBe(true)
    let { totalIgnored, totalMutants, totalFiles } = expected.summary
    expect(summary.split('\n')).toStrictEqual([
      `${'mutants'.padEnd(16)}${totalMutants} in ${totalFiles} files, ${totalIgnored} ignored`,
      `${'warnings'.padEnd(16)}${expected.summary.totalWarnings}`,
    ])
    expect(process.exitCode).toBeUndefined()
  })

  it('prints the same mutants, by full id and by the position each one shows, in the agent format', async () => {
    await runCli('list', 'test/fixtures/list/source', '--format', 'agent')

    let lines = (consoleInfoSpy.mock.calls[0]![0] as string).split('\n')
    let file = ''
    let printed: string[] = []
    for (let [index, line] of lines.entries()) {
      if (lines[index - 1] === '') {
        file = line
      } else if (line.startsWith('  ') && line[2] !== ' ') {
        let [id, location, mutator] = line.trim().split(' ', 3)
        printed.push(`${id} ${file}:${location} ${mutator}`)
      }
    }
    expect(printed).toStrictEqual(
      expectedShown.map(mutant => {
        let { column, line } = mutant.focus ?? mutant
        return `${mutant.id} ${mutant.file}:${line}:${column} ${mutant.mutator}`
      }),
    )
    let { totalIgnored, totalMutants, totalFiles } = expected.summary
    expect(lines[0]).toBe(
      `mootant list · preset recommended · ${totalMutants} mutants in ${totalFiles} files, ${totalIgnored} ignored`,
    )
    expect(process.exitCode).toBeUndefined()
  })

  it.each([
    { skipped: expectedSkipped, preset: 'recommended', report: expected },
    {
      skipped: expectedStrictSkipped,
      report: expectedStrict,
      preset: 'strict',
    },
  ])(
    'lists the same mutants and ids, and the expected skipped ones, with --skipped ($preset)',
    async ({
      skipped: expectedPresetSkipped,
      report: expectedPresetReport,
      preset,
    }) => {
      await runCli(
        'list',
        'test/fixtures/list/source',
        '--json',
        '--verbose',
        '--skipped',
        '--preset',
        preset,
      )

      let { skipped, ...report } = JSON.parse(
        consoleInfoSpy.mock.calls[0]![0] as string,
      ) as ListReport
      let { skippedByCategory, totalSkipped, ...summary } = report.summary

      expect({ ...report, summary }).toStrictEqual(expectedPresetReport)
      expect({
        summary: { skippedByCategory, totalSkipped },
        skipped,
      }).toStrictEqual(expectedPresetSkipped)
      expect(skipped!.length).toBeGreaterThan(0)
      expect(totalSkipped).toBe(skipped!.length)
      expect(
        Object.values(skippedByCategory!).reduce(
          (sum, count) => sum + count,
          0,
        ),
      ).toBe(skipped!.length)
    },
  )

  it.each([
    { options: ['--json'], entries: 'mutants', preset: 'strict' },
    { options: ['--json', '--verbose'], entries: 'mutants', preset: 'strict' },
    {
      options: ['--json', '--verbose', '--skipped'],
      preset: 'recommended',
      entries: 'skipped',
    },
  ] as const)(
    'prints $options for a lookup table under $preset in a size linear in the table',
    async ({ options, entries, preset }) => {
      let [small, large] = [400, 800].map(
        count => `test/fixtures/table/entities-${count}.js`,
      )
      await runCli('list', small!, ...options, '--preset', preset)
      await runCli('list', large!, ...options, '--preset', preset)
      let reports = consoleInfoSpy.mock.calls.map(([text]) => text as string)

      expect(
        reports.map(
          text =>
            (JSON.parse(text) as SlimListReport)[entries]!.filter(
              entry => entry.mutator === 'object-property',
            ).length,
        ),
      ).toStrictEqual([400, 800])
      expect(reports[1]!.length / reports[0]!.length).toBeLessThanOrEqual(2.5)
      expect(consoleWarnSpy).not.toHaveBeenCalled()
      expect(process.exitCode).toBeUndefined()
    },
  )

  it('prints the same mutants before the skipped section in the text format', async () => {
    await runCli('list', 'test/fixtures/list/source')
    let plain = consoleInfoSpy.mock.calls[0]![0] as string
    await runCli('list', 'test/fixtures/list/source', '--skipped')
    let withSkipped = consoleInfoSpy.mock.calls[1]![0] as string

    let body = plain.split('\n\n').slice(2).join('\n\n')
    let [, summary = '', ...rest] = withSkipped.split('\n\n')
    expect(rest.join('\n\n').startsWith(`${body}\n\nskipped:\n\n`)).toBe(true)
    expect(summary.split('\n', 2)[1]).toMatch(/^skipped {9}\d+: /u)
  })

  it('prints re-check commands that run a mutant again when the run did not use the cache', async () => {
    let { remove, print } = await createProject()

    /**
     * Runs the re-check command of the only survivor of a run.
     *
     * @param command - Command line of the run.
     * @returns The re-check command, the survivor's id and, from the report of
     *   the re-check, the id, status and source of the verdict of each mutant.
     */
    async function recheck(
      command: string,
    ): Promise<{ mutants: unknown[]; command: string; id: string }> {
      let report = JSON.parse(await print(`${command} --json`)) as {
        mutants: SlimRunReportMutant[]
      }
      let [survivor, ...others] = report.mutants
      expect(others).toStrictEqual([])
      let { mutants } = JSON.parse(
        await print(`${survivor!.recheck!} --json --verbose --all`),
      ) as RunReport
      return {
        mutants: mutants.map(({ cached, status, id }) => [id, status, cached]),
        command: survivor!.recheck!,
        id: survivor!.id,
      }
    }

    try {
      let cached = await recheck('mootant run src')
      let { id } = cached

      expect(cached).toStrictEqual({
        command: `mootant run src --mutant ${id}`,
        mutants: [[id, 'Survived', true]],
        id,
      })
      await expect(
        recheck('mootant run src --no-cache'),
      ).resolves.toStrictEqual({
        command: `mootant run src --no-cache --mutant ${id}`,
        mutants: [[id, 'Survived', false]],
        id,
      })

      let text = await print('mootant run src --no-cache')

      expect(text).toMatch(/^● mootant run src --no-cache {2}/u)
      expect(text).toMatch(
        /\nre-check one: mootant run src --no-cache --mutant \w+$/u,
      )
      expect(id.startsWith(text.split(' ').at(-1)!)).toBe(true)
      await expect(
        print('mootant run src --no-cache --format agent'),
      ).resolves.toContain(
        '\nrecheck: mootant run src --no-cache --format agent --all --mutant <id>\n',
      )
    } finally {
      await remove()
    }
  }, 60_000)

  it('tells the JSON report of a run limited by ids from that of the whole run, which it otherwise looks like', async () => {
    let { remove, print } = await createProject()

    /**
     * Runs a command line and reads its JSON report.
     *
     * @param command - Command line with `--json`.
     * @returns The report.
     */
    async function read(command: string): Promise<RunReport> {
      return JSON.parse(await print(command)) as RunReport
    }

    try {
      let whole = await read('mootant run src --json --all --verbose')
      let all = whole.mutants.map(mutant => mutant.id)
      let [id] = all
      let single = await read(
        `mootant run src --json --all --verbose --mutant ${id}`,
      )

      expect(all.length).toBeGreaterThan(1)
      for (let report of [whole, single]) {
        expect(report).toMatchObject({
          configHash: whole.configHash,
          mootantVersion: version,
          command: 'run',
          listed: 'all',
          since: null,
        })
      }
      expect(whole.filteredById).toBe(false)
      expect(single.filteredById).toBe(true)
      expect(single.mutants.map(mutant => mutant.id)).toStrictEqual([id])

      let every = await read(
        `mootant run src --json --all --verbose ${all.map(entry => `--mutant ${entry}`).join(' ')}`,
      )

      expect(every.mutants.map(mutant => mutant.id)).toStrictEqual(all)
      expect(every.filteredById).toBe(true)
      await expect(read('mootant run src --json')).resolves.toHaveProperty(
        'filteredById',
        false,
      )
      await expect(
        read(`mootant run src --json --mutant ${id!.slice(0, 6)}`),
      ).resolves.toHaveProperty('filteredById', true)
    } finally {
      await remove()
    }
  }, 60_000)
})
