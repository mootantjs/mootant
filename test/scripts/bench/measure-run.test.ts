import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { measureRun } from '../../../scripts/bench/measure-run'

/**
 * Scenario that runs in the project of the checkout.
 */
const SCENARIO = { command: ['list', 'src'], project: 'bench', name: 'list' }

/**
 * Report with one mutant.
 */
const REPORT = JSON.stringify({
  mutants: [
    {
      mutator: 'comparison-operator',
      status: 'Pending',
      file: 'src/é.js',
      column: 10,
      id: 'a1b2',
      line: 2,
    },
  ],
})

describe('measureRun', () => {
  let checkout: string
  let output: string

  /**
   * Writes the program that stands in for mootant.
   *
   * @param source - CommonJS source with `fs` in scope.
   */
  async function writeLauncher(source: string): Promise<void> {
    await writeFile(
      path.join(checkout, 'bin/bench.js'),
      `let fs = require('node:fs')\n${source}`,
    )
  }

  beforeEach(async () => {
    checkout = await mkdtemp(path.join(tmpdir(), 'mootant-bench-test-'))
    output = path.join(checkout, 'output')
    await mkdir(path.join(checkout, 'bin'))
    await mkdir(path.join(checkout, 'bench/node_modules/.cache/mootant'), {
      recursive: true,
    })
  })

  afterEach(async () => {
    await rm(checkout, { recursive: true, force: true })
  })

  it('measures the whole process, its output and its memory', async () => {
    await writeLauncher(`
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
      fs.writeSync(3, '2048')
      console.log(${JSON.stringify(REPORT)})
    `)
    let sample = measureRun(SCENARIO, checkout, output)

    expect(sample.ms).toBeGreaterThan(150)
    expect(sample.memory).toBe(2048)
    expect(sample.stdout).toBe(REPORT.length + 2)
    expect([...sample.mutants.keys()]).toStrictEqual(['a1b2'])
  })

  it('passes the arguments in the folder of the project', async () => {
    await writeLauncher(`
      fs.writeFileSync('call.json', JSON.stringify(process.argv.slice(2)))
      console.log(${JSON.stringify(REPORT)})
    `)
    measureRun(SCENARIO, checkout, output)

    await expect(
      import(path.join(checkout, 'bench/call.json'), {
        with: { type: 'json' },
      }),
    ).resolves.toMatchObject({ default: ['list', 'src'] })
  })

  it.each([
    { cache: undefined, isKept: true },
    { cache: 'empty', isKept: false },
    { cache: 'full', isKept: true },
  ] as const)('keeps the cache: $isKept for $cache', async row => {
    await writeLauncher(`console.log(${JSON.stringify(REPORT)})`)
    measureRun({ ...SCENARIO, cache: row.cache }, checkout, output)

    expect(existsSync(path.join(checkout, 'bench/node_modules/.cache'))).toBe(
      row.isKept,
    )
  })

  it('rejects a run that fails, with what it printed', async () => {
    await writeLauncher(`
      console.log(${JSON.stringify(REPORT)})
      console.error('No such preset.')
      process.exitCode = 1
    `)

    expect(() => measureRun(SCENARIO, checkout, output)).toThrow(
      'mootant ended with 1.\nNo such preset.',
    )
  })

  it.skipIf(process.platform === 'win32')(
    'rejects a run that a signal stops',
    async () => {
      await writeLauncher(`
        console.log(${JSON.stringify(REPORT)})
        process.kill(process.pid, 'SIGKILL')
      `)

      expect(() => measureRun(SCENARIO, checkout, output)).toThrow(
        'mootant ended with SIGKILL.',
      )
    },
  )

  it('rejects a broken report of a run that passed', async () => {
    await writeLauncher(`console.log(${JSON.stringify(REPORT.slice(0, -5))})`)

    expect(() => measureRun(SCENARIO, checkout, output)).toThrow(SyntaxError)
  })
})
