import type { MockInstance } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readdir, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Scenario } from '../../../scripts/bench/types/scenario'
import type { Sample } from '../../../scripts/bench/types/sample'

import { createBenchSample } from '../../helpers/create-bench-sample'

let { prepareCheckout, measureRun, expected } = vi.hoisted(() => ({
  prepareCheckout: vi.fn<(checkout: string, commit: string) => Promise<void>>(),
  measureRun: vi.fn<(scenario: Scenario, checkout: string) => Sample>(),
  expected: [] as string[],
}))

vi.mock(import('../../../scripts/bench/prepare-checkout'), () => ({
  prepareCheckout,
}))
vi.mock(import('../../../scripts/bench/measure-run'), () => ({ measureRun }))
vi.mock('../../../scripts/bench/expected.json', () => ({ default: expected }))

/**
 * Gives what both builds report when nothing is wrong.
 *
 * @param scenario - Scenario to run.
 * @returns Measured run.
 */
function runWell({ command, runner, cache }: Scenario): Sample {
  let runs = cache === 'full' ? 'cached 1' : 'dry 1, isolated 1'
  return createBenchSample({
    runs: command[0] === 'run' ? `${runner}: ${runs}` : 'none',
  })
}

describe('bench', () => {
  let folder: string
  let originalArgv: string[]
  let originalExitCode: typeof process.exitCode
  let consoleInfoSpy: MockInstance<typeof console.info>
  let consoleErrorSpy: MockInstance<typeof console.error>

  /**
   * Runs the bench as if it was started with the given arguments.
   *
   * @param argv - Arguments after the name of the script.
   * @returns What it printed to stdout and to stderr.
   */
  async function runBench(
    ...argv: string[]
  ): Promise<{ report: string; log: string }> {
    process.argv = ['node', 'scripts/bench/index.ts', ...argv]
    await import('../../../scripts/bench/index')
    let [report, log] = [consoleInfoSpy, consoleErrorSpy].map(spy =>
      spy.mock.calls.map(([text]) => String(text)).join('\n'),
    )
    return { report: report!, log: log! }
  }

  beforeEach(async () => {
    vi.resetModules()
    folder = await mkdtemp(path.join(tmpdir(), 'mootant-bench-test-'))
    for (let name of ['TMPDIR', 'TEMP']) {
      vi.stubEnv(name, folder)
    }
    vi.stubEnv('GITHUB_ACTIONS', '')
    originalArgv = process.argv
    originalExitCode = process.exitCode
    process.exitCode = undefined
    consoleInfoSpy = vi.spyOn(console, 'info').mockReturnValue()
    consoleErrorSpy = vi.spyOn(console, 'error').mockReturnValue()
    prepareCheckout.mockImplementation(async checkout => {
      await mkdir(checkout)
    })
    measureRun.mockImplementation(runWell)
    expected.length = 0
  })

  afterEach(async () => {
    process.argv = originalArgv
    process.exitCode = originalExitCode
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    await rm(folder, { recursive: true, force: true })
  })

  it('passes two builds that report the same', async () => {
    let { report, log } = await runBench('HEAD')

    expect(process.exitCode).toBeUndefined()
    expect(report).toContain('None: the same mutants, verdicts and test runs.')
    expect(report).toContain('| vitest |')
    expect(log).not.toContain('error: ')
    expect(log).not.toContain('warning: ')
  })

  it('leaves only the reports of the runs behind', async () => {
    await runBench('HEAD')
    let [directory] = await readdir(folder)

    await expect(readdir(path.join(folder, directory!))).resolves.toStrictEqual(
      ['reports'],
    )
  })

  it.each(['base', 'head'])(
    'fails when the %s cannot run a scenario, and measures the others',
    async side => {
      measureRun.mockImplementation((scenario, checkout) => {
        if (scenario.name === 'mocha' && path.basename(checkout) === side) {
          throw new Error('mootant ended with 1.\nNo such adapter.')
        }
        return runWell(scenario)
      })
      let { report, log } = await runBench('HEAD')

      expect(process.exitCode).toBe(1)
      expect(log).toContain(
        `error: mocha is not compared. The ${side}: mootant ended with 1.\nNo such adapter.`,
      )
      expect(report).toContain('### Not compared')
      expect(report).toContain('| vitest |')
      expect(report).not.toContain('| mocha |')
    },
  )

  it.each([
    { title: 'fails on', exitCode: 1, list: [] },
    {
      list: ['jest: test runs: jest: dry 1, isolated 1 → jest: dry 1'],
      title: 'passes with',
      exitCode: undefined,
    },
  ])('$title a difference when the list has $list', async row => {
    expected.push(...row.list)
    measureRun.mockImplementation((scenario, checkout) =>
      scenario.name === 'jest' && path.basename(checkout) === 'head' ?
        { ...runWell(scenario), runs: 'jest: dry 1' }
      : runWell(scenario),
    )
    let { report } = await runBench('HEAD')

    expect(process.exitCode).toBe(row.exitCode)
    expect(report).toContain(
      '"jest: test runs: jest: dry 1, isolated 1 → jest: dry 1"',
    )
  })

  it('only warns about a slower head, in CI as an annotation', async () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true')
    measureRun.mockImplementation((scenario, checkout) => ({
      ...runWell(scenario),
      ms: path.basename(checkout) === 'head' ? 150 : 100,
    }))
    let { log } = await runBench('HEAD')

    expect(process.exitCode).toBeUndefined()
    expect(log).toContain('::warning::list core is slower: 50.0%, 50 ms.')
  })

  it.each(['base', 'head'])(
    'fails when the %s does not build, once the other one is done',
    async side => {
      let isDone = false
      prepareCheckout.mockImplementation(async checkout => {
        if (path.basename(checkout) === side) {
          throw new Error('pnpm run failed')
        }
        await new Promise(resolve => {
          setTimeout(resolve, 20)
        })
        await mkdir(checkout)
        isDone = true
      })

      await expect(runBench('HEAD')).rejects.toThrow('pnpm run failed')

      let [directory] = await readdir(folder)

      expect(isDone).toBe(true)
      expect(measureRun).not.toHaveBeenCalled()
      await expect(
        readdir(path.join(folder, directory!)),
      ).resolves.toStrictEqual(['reports'])
    },
  )

  it('asks for a commit to compare with', async () => {
    await expect(runBench()).rejects.toThrow('pnpm bench <base> [head]')
  })
})
