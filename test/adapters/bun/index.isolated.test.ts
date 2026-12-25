import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { loadPastMootant } from '../../helpers/load-past-mootant'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { createBunScope } from '../../helpers/create-bun-scope'
import { switchSource } from '../../helpers/switch-source'
import { bunAdapter } from '../../../adapters/bun/index'
import { runMutants } from '../../../core/run-mutants'

/**
 * Message of a mutant whose units gave no facts twice.
 */
const UNREPORTED = 'The test runner did not report this mutant.'

/**
 * Source of the rows: `value()` reaches its mutant in the middle of a test
 * file, which makes -1 of 3, `START` as the file loads, which makes 4 of 2, and
 * `other()` has a mutant that no row runs.
 */
const SOURCE = `
export let value = (): number => 1 + 2
export let START = 3 - 1
export let other = (): number => 5 - 1
`

/**
 * File that the first process of a project leaves. It lies in a folder of
 * caches, whose files count for nothing, so a unit that writes it keeps its
 * bail.
 */
const MARK = 'node_modules/.cache/ran.txt'

/**
 * What the test files of the rows import, and `again`, which is false only in
 * the first process of the project, the one without a mutant.
 */
const HEAD = `
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, writeFileSync } from 'node:fs'
import { START, other, value } from './src/value.ts'
let again = existsSync('${MARK}')
writeFileSync('${MARK}', '')
`

/**
 * What the run of the mutants of a project gave.
 */
interface ProjectRun {
  /**
   * Facts of the isolated units in the order they ran; null for a unit without
   * facts.
   */
  units: (IsolatedFacts | null)[]

  /**
   * Warnings and errors the run reported.
   */
  diagnostics: Diagnostic[]

  /**
   * Verdicts of the mutants, in the order of the source.
   */
  verdicts: MutantResult[]
}

/**
 * Projects and sessions of the current test, which `cleanUp` removes and
 * closes.
 */
let { clearVariables, createProject, cleanUp, start } = createBunScope()

/**
 * Runs a mutant of `SOURCE` in a project with one test file as `mootant run src
 * --mutant` does without a cache, and keeps the facts of every isolated unit.
 *
 * @param body - Text of the test file after its imports.
 * @param setup - What differs from the mutant of `value()`.
 * @param setup.replacement - Text that the mutant puts in.
 * @param setup.output - Receives what the test processes print.
 * @returns The verdicts, the facts and the diagnostics.
 */
async function run(
  body: string,
  setup: {
    replacement?: string
    output?: string[]
  } = {},
): Promise<ProjectRun> {
  let { replacement = '1 - 2', output } = setup
  let root = await createProject({
    [path.join(path.dirname(MARK), 'other.txt')]: '',
    'a.test.ts': `${HEAD}${body}`,
    'src/value.ts': SOURCE,
  })
  let { mutants } = await switchSource(root, 'src/value.ts')
  let adapter = bunAdapter()
  let units: (IsolatedFacts | null)[] = []
  let result = await runMutants({
    builtIns: createBuiltIns('bun', {
      ...adapter,
      start: async (context: AdapterContext) => {
        let session = await adapter.start({
          ...context,
          onOutput: text => {
            output?.push(text)
          },
        })
        return {
          ...session,
          runIsolated: async plan => {
            let isolated = await session.runIsolated(plan)
            let byUnit = new Map(
              isolated.units.map(facts => [facts.unit, facts]),
            )
            units.push(
              ...plan.units.map((_, index) => byUnit.get(index) ?? null),
            )
            return isolated
          },
        }
      },
    }),
    mutantIds: mutants
      .filter(mutant => mutant.replacement === replacement)
      .map(mutant => mutant.id),
    paths: ['src'],
    concurrency: 2,
    cache: false,
    cwd: root,
  })
  return {
    verdicts: result.results.filter(
      entry => entry.mutant.replacement === replacement,
    ),
    diagnostics: result.diagnostics,
    units,
  }
}

describe('bunAdapter', { timeout: 60_000 }, () => {
  beforeEach(clearVariables)

  afterEach(cleanUp)

  it.each<{
    verdict: [string, string | null, string | null]
    facts: Record<string, unknown>
    replacement?: string
    title: string
    body: string
  }>([
    {
      facts: {
        tests: [
          { message: null, failed: false, reached: true },
          {
            message: 'expect(received).toBe(expected)',
            reached: true,
            failed: true,
          },
        ],
      },
      body: `
test('a', () => { value(); START })
test('b', () => { expect(value()).toBe(3) })
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      title: 'a test that fails after it reached the mutant',
    },
    {
      facts: { tests: [{ failed: false, reached: true }], reached: true },
      title: 'tests that reach the mutant and pass',
      body: `test('a', () => { value() })`,
      verdict: ['Survived', null, null],
    },
    {
      body: `
test('a', () => { expect(value()).toBe(3) })
test('b', () => { expect(value()).toBe(3) })
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      title: 'a test that fails, after which no test runs',
      facts: { tests: [{ failed: true }] },
    },
    {
      body: `
test.failing('a', () => { value(); throw new Error('expected') })
test('b', () => { expect(value()).toBe(3) })
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      title: 'a test that fails after one that is expected to fail',
      facts: { tests: [{ failed: false }, { failed: true }] },
    },
    {
      body: `
let ran = false
test('a', () => { expect(value()).toBe(3) })
test('b', () => { ran = true })
afterAll(() => { if (!ran) process.exit(1) })
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      facts: { tests: [{ failed: true }], incomplete: null },
      title: 'an exit that only the bail brings about',
    },
    {
      body: `
let ran = false
test('a', () => { expect(value()).toBe(3) })
test('b', () => { ran = true })
afterAll(() => { while (!ran) {} })
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      facts: { tests: [{ failed: true }], incomplete: null },
      title: 'a hang that only the bail brings about',
    },
    {
      body: `
test('a', async () => { if (value() !== 3) await new Promise(() => {}) }, 50)
`,
      facts: { tests: [{ timedOut: true, failed: true }], incomplete: null },
      verdict: ['Timeout', 'time-limit', 'test timed out'],
      title: 'a test that runs out of its own time limit',
    },
    {
      body: `
beforeAll(() => { if (value() !== 3) throw new Error('no server') })
test('a', () => {})
`,
      facts: { hookError: 'no server', timedOut: false, tests: [] },
      verdict: ['Killed', 'hook-error', 'no server'],
      title: 'a suite hook that fails',
    },
    {
      verdict: [
        'Timeout',
        'time-limit',
        'A suite hook ran out of its time limit.',
      ],
      body: `
beforeAll(async () => { if (value() !== 3) await new Promise(() => {}) }, 50)
test('a', () => {})
`,
      title: 'a suite hook that runs out of its time limit',
      facts: { timedOut: true },
    },
    {
      body: `
describe('a', () => {
  afterAll(async () => {
    if (value() !== 3) setTimeout(() => { throw new Error('late') }, 3)
    await Bun.sleep(12)
  })
  test('b', () => {})
})
test('c', () => {})
`,
      facts: { strays: ['late'], hookError: null },
      verdict: ['Killed', 'stray-error', 'late'],
      title: 'an error outside tests',
    },
    {
      body: `
if (value() !== 3) throw new Error('no config')
test('a', () => {})
`,
      facts: { loadError: 'no config', reached: true, tests: [] },
      verdict: ['Killed', 'load-error', 'no config'],
      title: 'a test file that fails to load',
    },
    {
      body: `test('a', () => { if (value() !== 3) process.exit(0) })`,
      facts: { incomplete: 'crash', reached: true },
      title: 'a process that exits in a test',
      verdict: ['Killed', 'crash', null],
    },
    {
      body: `
test('a', () => { if (value() !== 3) process.kill(process.pid, 'SIGKILL') })
`,
      facts: { incomplete: 'crash', reached: true },
      title: 'a process that a signal ends',
      verdict: ['Killed', 'crash', null],
    },
    {
      facts: {
        hookError:
          'The test process ended with exit code 3 though no test failed.',
        tests: [{ failed: false }],
      },
      verdict: [
        'Killed',
        'hook-error',
        'The test process ended with exit code 3 though no test failed.',
      ],
      body: `test('a', () => { if (value() !== 3) process.exitCode = 3 })`,
      title: 'a process that ends with another exit code',
    },
    {
      body: `test('a', () => { if (value() !== 3) for (;;) {} })`,
      facts: { incomplete: 'hang', reached: true },
      verdict: ['Timeout', 'hang', null],
      title: 'a test that never ends',
    },
    {
      verdict: [
        'Timeout',
        'hit-limit',
        expect.stringMatching(/^mootant stopped the test after \d+/u) as string,
      ],
      facts: { tests: [{ failed: true }], incomplete: null },
      title: 'a test that reaches the mutant without an end',
      body: `test('a', () => { while (value() !== 3) {} })`,
    },
    {
      verdict: [
        'Killed',
        'assertion',
        'Expected more assertions, but only received 0',
      ],
      body: `
test(() => { expect.assertions(1); if (value() === 3) expect(1).toBe(1) })
`,
      title: 'a test without a title that fails after its end',
      facts: { tests: [{ reached: true, failed: true }] },
    },
    {
      body: `
test.failing('a', () => { throw new Error('always') })
test.failing('a', () => { expect(value()).not.toBe(3) })
`,
      verdict: [
        'Killed',
        'assertion',
        'test marked with .failing() did not throw',
      ],
      title: 'a test that has to fail and passes, after one of its name',
      facts: { tests: [{ reached: true, failed: true }] },
    },
    {
      body: `
let opened = 0
let extended = test.extend({
  db: [async ({}, use) => {
    opened += 1
    if (opened === 1 && value() !== 3) throw new Error('no table')
    await use()
  }, { auto: true }],
})
extended('a', () => {})
extended('a', () => {})
`,
      title: 'a test whose fixture fails, before one of its name that passes',
      facts: { tests: [{ reached: true, failed: true }] },
      verdict: ['Killed', 'assertion', 'no table'],
    },
    {
      body: `
import { test as run } from 'node:test'
run('a', async context => {
  await context.test('later', { todo: true }, () => { throw new Error('todo') })
  await context.test('b', () => { expect(value()).toBe(3) })
})
`,
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      title: 'a subtest that fails after one that may fail',
      facts: { tests: [{ reached: true, failed: true }] },
    },
    {
      verdict: ['Killed', 'assertion', 'expect(received).toBe(expected)'],
      title: 'a mutant that the test file reaches as it loads',
      facts: { tests: [{ failed: true }], reached: true },
      body: `test('a', () => { expect(START).toBe(2) })`,
      replacement: '3 + 1',
    },
  ])(
    'tells the core of $title',
    async ({ replacement, verdict, facts, body }) => {
      let { verdicts, units } = await run(body, { replacement })

      expect(
        verdicts.map(({ message, status, cause }) => [status, cause, message]),
      ).toStrictEqual([verdict])
      expect(units[0]).toMatchObject(facts)
    },
  )

  it.each<{
    facts: Record<string, unknown> | null
    verdict: [string, string | null]
    codes?: string[]
    title: string
    body: string
  }>([
    {
      facts: {
        tests: [
          { message: 'flake', reached: false, failed: true },
          { failed: false, reached: true },
        ],
      },
      body: `
test('a', () => { if (again) throw new Error('flake') })
test('b', () => { value() })
`,
      verdict: ['Survived', null],
      title: 'a test that fails',
    },
    {
      verdict: [
        'Error',
        '1 test in a.test.ts that reaches this mutant did not run: port taken',
      ],
      body: `
beforeAll(() => { if (again) throw new Error('port taken') })
test('a', () => { value() })
`,
      facts: { hookError: 'port taken', reached: false, tests: [] },
      title: 'a suite hook that keeps the test from running',
      codes: ['tests-stopped-early'],
    },
    {
      body: `
describe('a', () => {
  beforeAll(() => { if (again) throw new Error('port taken') })
  test('b', () => {})
})
test('c', () => { value() })
`,
      title: 'a suite hook, after which another test reaches it',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
    {
      body: `
describe('a', () => {
  afterAll(async () => {
    if (again) setTimeout(() => { throw new Error('late') }, 3)
    await Bun.sleep(12)
  })
  test('b', () => {})
})
test('c', () => { value() })
`,
      title: 'an error outside tests',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
    {
      verdict: [
        'Error',
        'a.test.ts failed to load before it reached this mutant: cold cache',
      ],
      body: `
test('a', () => { value() })
if (again) throw new Error('cold cache')
`,
      facts: { loadError: 'cold cache', reached: false },
      title: 'a test file that does not load',
      codes: ['tests-stopped-early'],
    },
    {
      body: `
test('a', () => { if (again) process.exit(1) })
test('b', () => { value() })
`,
      verdict: ['Error', UNREPORTED],
      title: 'a process that exits',
      facts: null,
    },
    {
      body: `
test('a', () => { if (again) for (;;) {} })
test('b', () => { value() })
`,
      title: 'a test that never ends',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
    {
      body: `
test('a', () => { if (again) process.exitCode = 3 })
test('b', () => { value() })
`,
      verdict: ['Error', UNREPORTED],
      title: 'another exit code',
      facts: null,
    },
    {
      body: `
test('a', () => { if (again) for (let i = 0; i < 1e6; i += 1) other() })
test('b', () => { value() })
`,
      title: 'a test that passes the hit limit elsewhere',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
    {
      body: `
beforeAll(() => { if (again) throw new Error('port taken'); value() })
test('a', () => {})
`,
      title: 'a suite hook that alone would reach it',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
    {
      body: `
import { test as run } from 'node:test'
run('a', async context => {
  await context.test('b', () => { if (again) throw new Error('port taken') })
  await context.test('c', () => { value() })
})
`,
      verdict: [
        'Error',
        '"a" in a.test.ts failed before it reached this mutant: port taken',
      ],
      title: 'a subtest, after which another one reaches it',
      facts: { tests: [{ reached: false, failed: true }] },
      codes: ['tests-stopped-early'],
    },
    {
      body: `
import { afterEach, test as run } from 'node:test'
afterEach(() => { value() })
run('a', () => { if (again) throw new Error('flake') })
`,
      verdict: [
        'Error',
        '"a" in a.test.ts failed before it reached this mutant: flake',
      ],
      title: 'a test of node:test, whose own hook reaches it then',
      facts: { tests: [{ reached: false, failed: true }] },
      codes: ['tests-stopped-early'],
    },
    {
      body: `
test('a', () => { if (again) throw new Error('flake') })
afterAll(() => { START; value() })
`,
      title: 'a test, with a mutant that only a hook reaches',
      verdict: ['Error', UNREPORTED],
      facts: null,
    },
  ])(
    'puts nothing on a mutant for what fails before it is reached: $title',
    async ({ codes = [], verdict, facts, body }) => {
      let { diagnostics, verdicts, units } = await run(body)

      expect(
        verdicts.map(({ message, status }) => [status, message]),
      ).toStrictEqual([verdict])
      expect(units.slice(0, 1)).toMatchObject([facts])
      expect(diagnostics.map(({ code }) => code)).toStrictEqual(codes)
    },
  )

  it.each([undefined, 'local', 'false'])(
    'writes no snapshot that a mutant asks for with a CI of %s, and leaves the variable to the tests',
    async value => {
      vi.stubEnv('CI', value)
      let { verdicts } = await run(`
test('a', () => {
  expect(process.env.CI).toBe(${JSON.stringify(value)})
  if (value() !== 3) expect('new').toMatchSnapshot()
})
`)

      expect(verdicts).toMatchObject([
        {
          message: expect.stringContaining('snapshot') as string,
          status: 'Killed',
        },
      ])
    },
  )

  it('counts a kill only once a second unit repeats it', async () => {
    let { diagnostics, verdicts, units } = await run(`
let twice = existsSync('twice.txt')
if (again) writeFileSync('twice.txt', '')
test('a', () => { value(); if (again && !twice) throw new Error('by chance') })
`)

    expect(
      verdicts.map(verdict => [verdict.status, verdict.tries]),
    ).toStrictEqual([['Survived', 2]])
    expect(units).toMatchObject([
      { tests: [{ failed: true }] },
      { tests: [{ failed: false }] },
    ])
    expect(diagnostics.map(({ code }) => code)).toStrictEqual([
      'unconfirmed-kill',
    ])
  })

  it('prints what the tests print, without its own mark, and reads a failure after a flood of output', async () => {
    let output: string[] = []

    let { verdicts } = await run(
      `
test('a', () => { console.error('to stderr'); value() })
test('b', () => { if (value() !== 3) console.error('x'.repeat(20_000_000)) })
test('c', () => { console.log('to stdout'); expect(value()).toBe(3) })
`,
      { output },
    )

    expect(
      verdicts.map(({ message, status }) => [status, message]),
    ).toStrictEqual([['Killed', 'expect(received).toBe(expected)']])

    let printed = output.join('')

    expect(printed).toContain('to stderr')
    expect(printed).toContain('to stdout')
    expect(printed).not.toContain('mootant-reached')
    expect(printed.length).toBeGreaterThan(20_000_000)
  })

  it('has no facts for a unit whose source changed on the disk, and none for one that loads the source past mootant alone', async () => {
    let root = await createProject({
      'past.test.ts': `${loadPastMootant('src/value.ts')}
import { test } from 'bun:test'
test('a', async () => { (await loadPast()).value() })
`,
      'a.test.ts': `
import { test } from 'bun:test'
import { value } from './src/value.ts'
test('a', () => { value() })
`,
      'src/value.ts': SOURCE,
    })
    let { session, files, ends } = await start(root)
    let { switched, mutants } = await switchSource(root, 'src/value.ts')
    files.push(switched)
    let limits = { hitLimit: 1000, timeout: 5000 }
    let units = ['a.test.ts', 'past.test.ts'].map(name => ({
      file: path.join(root, name),
      mutant: mutants[0]!.id,
      project: '',
      limits,
    }))
    await session.dryRun(
      createDryRunRequest({ related: [switched.file], files: null }),
    )

    await expect(session.runIsolated({ units })).resolves.toMatchObject({
      units: [{ reached: true, unit: 0 }],
    })
    expect(ends.count).toBe(4)

    await writeFile(switched.file, `${SOURCE}// changed\n`)

    await expect(session.runIsolated({ units })).resolves.toStrictEqual({
      units: [],
    })
    expect(ends.count).toBe(6)
  })

  it('gives the error of a preload that fails for the mutant, although a hook of the preload fails for it too', async () => {
    let root = await createProject({
      'setup.ts': `
import { afterAll } from 'bun:test'
import { value } from './src/value.ts'
let server: { close(): void } | undefined
afterAll(() => { server!.close() })
if (value() !== 3) throw new Error('no port')
server = { close: () => {} }
`,
      'a.test.ts': `import { test } from 'bun:test'\ntest('a', () => {})\n`,
      'bunfig.toml': `[test]\npreload = ["./setup.ts"]\n`,
      'src/value.ts': SOURCE,
    })
    let { session, files } = await start(root)
    let { switched, mutants } = await switchSource(root, 'src/value.ts')
    files.push(switched)
    let unit = {
      limits: { hitLimit: 1000, timeout: 5000 },
      file: path.join(root, 'a.test.ts'),
      mutant: mutants[0]!.id,
      project: '',
    }

    await session.dryRun(
      createDryRunRequest({ related: [switched.file], files: null }),
    )

    let { units } = await session.runIsolated({ units: [unit] })

    expect(units).toMatchObject([
      { loadError: 'no port', hookError: null, reached: true, tests: [] },
    ])
    await expect(session.close()).resolves.toStrictEqual([])
  })

  it('starts processes ahead for the units to come', async () => {
    let root = await createProject({
      'a.test.ts': `
import { test } from 'bun:test'
import { value } from './src/value.ts'
test('a', async () => { value(); await Bun.sleep(60) })
`,
      'src/value.ts': SOURCE,
    })
    let { session, files } = await start(root)
    let { switched, mutants } = await switchSource(root, 'src/value.ts')
    files.push(switched)
    let file = path.join(root, 'a.test.ts')
    let dry = await session.dryRun(
      createDryRunRequest({ related: [switched.file], files: null }),
    )

    let { units } = await session.runIsolated({
      units: Array.from({ length: 4 }, () => ({
        limits: { hitLimit: 1000, timeout: 5000 },
        mutant: mutants[0]!.id,
        project: '',
        file,
      })),
    })

    expect(dry.tests).toHaveLength(1)
    expect(units.map(facts => facts.tests.length)).toStrictEqual([1, 1, 1, 1])
    expect(units[0]!.startup).toBeGreaterThan(0)
    expect(units.slice(1).some(facts => facts.startup === 0)).toBe(true)
    expect(
      units.every(facts => facts.duration >= 60 && facts.duration < 5000),
    ).toBe(true)
  })

  it('stops the units that run when the run is interrupted, and starts no more', async () => {
    let root = await createProject({
      'a.test.ts': `
import { test } from 'bun:test'
import { value } from './src/value.ts'
test('a', async () => {
  if (value() === 3) return
  console.log('begun')
  await Bun.sleep(30_000)
}, 60_000)
`,
      'src/value.ts': SOURCE,
    })
    let controller = new AbortController()
    let { session, output, files } = await start(root, {
      context: { signal: controller.signal, concurrency: 1 },
    })
    let { switched, mutants } = await switchSource(root, 'src/value.ts')
    files.push(switched)
    let unit = {
      limits: { timeout: 60_000, hitLimit: 1000 },
      file: path.join(root, 'a.test.ts'),
      mutant: mutants[0]!.id,
      project: '',
    }
    await session.dryRun(
      createDryRunRequest({ related: [switched.file], files: null }),
    )
    let aborted = 0
    let [ended] = await Promise.allSettled([
      session.runIsolated({ units: [unit, unit] }),
      vi.waitFor(
        () => {
          expect(output.map(({ text }) => text).join('')).toContain('begun')

          aborted = Date.now()
          controller.abort(new Error('interrupted'))
        },
        { timeout: 10_000 },
      ),
    ])

    expect(ended).toMatchObject({
      reason: { message: 'interrupted' },
      status: 'rejected',
    })
    expect(Date.now() - aborted).toBeLessThan(10_000)
  })
})
