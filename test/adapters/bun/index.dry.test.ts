import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { DryRunResult } from '../../../types/adapter/dry-run-result'

import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { loadPastMootant } from '../../helpers/load-past-mootant'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { shortenDryRuns } from '../../helpers/shorten-dry-runs'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { createBunScope } from '../../helpers/create-bun-scope'
import { switchSource } from '../../helpers/switch-source'
import { bunAdapter } from '../../../adapters/bun/index'
import { runMutants } from '../../../core/run-mutants'

/**
 * Character that begins the code of a color.
 */
const ESCAPE = '\u{1B}'

/**
 * Projects and sessions of the current test, which `cleanUp` removes and
 * closes.
 */
let { clearVariables, createProject, cleanUp, start } = createBunScope()

/**
 * Runs the test files of a project without a mutant in a session of its own.
 *
 * @param files - Contents of the files of the project by path.
 * @param command - Test command.
 * @returns Result of the dry run.
 */
async function run(
  files: Record<string, string>,
  command = 'bun test',
): Promise<DryRunResult> {
  let root = await createProject(files, { scripts: { test: command } })
  let { session } = await start(root)
  let tests = await session.listTestFiles()
  return session.dryRun(
    createDryRunRequest({ files: tests.map(file => ({ project: '', file })) }),
  )
}

/**
 * Lists what a dry run says of its tests.
 *
 * @param dry - Result of the dry run.
 * @returns Name, outcome and message of each test.
 */
function listTests(dry: DryRunResult): [string, string, string | null][] {
  return dry.tests.map(({ tries, name }) => {
    let facts = tries[0]!
    let ended = facts.failed ? 'failed' : 'passed'
    return [name, facts.skipped ? 'skipped' : ended, facts.message]
  })
}

describe('bunAdapter', { timeout: 60_000 }, () => {
  beforeEach(clearVariables)

  afterEach(cleanUp)

  it('reports each test with the sites it evaluated, the sites that ran outside tests, what it printed and the end of its unit', async () => {
    let root = await createProject({
      'math.test.ts': `
import { beforeAll, describe, expect, test } from 'bun:test'
import { add, isEven } from './math.ts'
describe('math', () => {
  beforeAll(async () => { isEven(2); await Bun.sleep(30) })
  test('adds', async () => { console.log('to stdout'); await Bun.sleep(20); expect(add(1, 2)).toBe(3) })
  test('knows even numbers', () => { console.error('to stderr'); expect(isEven(4)).toBe(true) })
  test.extend({})('skips itself', ({ skip }) => { add(1, 2); skip() })
})
`,
      'math.ts': `
export let add = (a: number, b: number): number => a + b
export let isEven = (n: number): boolean => n % 2 === 0
export let START = 1 + 1
`,
      'other.test.ts': `import { test } from 'bun:test'; test('other', () => {})`,
    })
    let { session, output, files, ends } = await start(root)
    let { switched, mutants } = await switchSource(root, 'math.ts')
    files.push(switched)

    let dry = await session.dryRun(
      createDryRunRequest({ related: [switched.file] }),
    )

    let test = path.join(root, 'math.test.ts')
    let [adds, even] = dry.tests
    /**
     * Lists the mutants of a line of the source.
     *
     * @param line - Number of the line, from 1.
     * @returns Their ids, sorted.
     */
    function listMutants(line: number): string[] {
      return mutants
        .filter(
          ({ start: from }) =>
            switched.original.slice(0, from).split('\n').length === line,
        )
        .map(mutant => mutant.id)
        .toSorted()
    }

    expect(listMutants(2).length).toBeGreaterThan(0)
    expect(listMutants(3).length).toBeGreaterThan(0)
    expect(listMutants(4).length).toBeGreaterThan(0)
    expect(dry.tests).toMatchObject([
      {
        id: getTestId(root, test, { name: 'math > adds', occurrence: 0 }),
        tries: [{ covers: listMutants(2), message: null, failed: false }],
        name: 'math > adds',
        file: test,
        line: 6,
      },
      {
        tries: [{ covers: listMutants(3), failed: false }],
        name: 'math > knows even numbers',
        line: 7,
      },
      {
        tries: [{ covers: listMutants(2), skipped: true }],
        name: 'math > skips itself',
        line: 8,
      },
    ])
    expect(adds!.tries[0]!.duration).toBeGreaterThanOrEqual(19)
    expect(even!.tries[0]!.hits).toBeGreaterThan(0)
    expect(dry.files).toMatchObject([
      {
        dependencies: expect.arrayContaining([test, switched.file]) as string[],
        covers: [...listMutants(3), ...listMutants(4)].toSorted(),
        concurrent: false,
        loadFailed: false,
        errors: [],
        file: test,
      },
    ])
    let { loadDuration, hookDuration } = dry.files[0]!

    expect(loadDuration + hookDuration).toBeGreaterThanOrEqual(29)
    expect(dry).toMatchObject({
      served: [switched.file],
      mismatched: [],
      unserved: [],
      outside: [],
      hung: [],
    })
    let printed = output.filter(chunk => chunk.file === test)

    expect(printed.map(chunk => chunk.text).join('')).toContain('to stdout')
    expect(printed.map(chunk => chunk.text).join('')).toContain('to stderr')
    expect(ends.count).toBe(2)
  })

  it('tells what became of the tests in all the forms of Bun, those that Bun skipped left out', async () => {
    let dry = await run({
      'forms.test.ts': `
import { describe, expect, test, it } from 'bun:test'
let attempts = 0
let runs = 0
let second = Promise.withResolvers()
let own = test.extend({ task: async ({}, use) => { await use({ title: 'own' }) } })
test('twice', () => {})
test('twice', () => { throw new Error('the second') })
test.each([[1, 2], [3, 4]])('%i and %i', (a, b) => { expect(a + b).toBe(3) })
describe.each(['x', 'y'])('suite %s', name => { it('runs', () => { expect(name).toBe('x') }) })
test.skip('skipped', () => {})
test.todo('to write')
test.skipIf(true)('left out', () => {})
test.if(true)('taken', () => {})
test.failing('fails as it should', () => { throw new Error('wanted') })
test.failing('passes though it should fail', () => {})
test('in the end', () => { attempts += 1; if (attempts < 3) throw new Error('not yet') }, { retry: 3 })
test('again and again', () => { runs += 1 }, { repeats: 4 })
test('ran five times', () => { expect(runs).toBe(5) })
test('with a callback', done => { setTimeout(() => done(), 1) })
test('with a failed callback', done => { setTimeout(() => done(new Error('from the callback')), 1) })
test.concurrent('at once 1', async () => { await second.promise; await Bun.sleep(1) })
test.concurrent('at once 2', async () => { await Bun.sleep(1); second.resolve(); throw new Error('at once') })
test('slow', async () => { await Bun.sleep(1000) }, 20)
test('a > b "c" <d> & \\u{1B}[31m \\n e', () => {})
own('has a task of its own', ({ task }) => { expect(task.title).toBe('own') })
test(() => {})
describe('suite', () => { test(() => { throw new Error('no title') }) })
`,
    })

    expect(listTests(dry)).toStrictEqual([
      ['twice', 'passed', null],
      ['twice', 'failed', 'the second'],
      ['1 and 2', 'passed', null],
      ['3 and 4', 'failed', 'expect(received).toBe(expected)'],
      ['suite x > runs', 'passed', null],
      ['suite y > runs', 'failed', 'expect(received).toBe(expected)'],
      ['taken', 'passed', null],
      ['fails as it should', 'passed', null],
      [
        'passes though it should fail',
        'failed',
        expect.stringContaining('failing') as string,
      ],
      ['in the end', 'passed', null],
      ['again and again', 'passed', null],
      ['ran five times', 'passed', null],
      ['with a callback', 'passed', null],
      ['with a failed callback', 'failed', 'from the callback'],
      ['at once 2', 'failed', 'at once'],
      ['at once 1', 'passed', null],
      [
        'slow',
        'failed',
        expect.stringContaining('The test has a limit of 20 ms') as string,
      ],
      [`a > b "c" <d> & ${ESCAPE}[31m \n e`, 'passed', null],
      ['has a task of its own', 'passed', null],
      ['(unnamed)', 'passed', null],
      ['suite > (unnamed)', 'failed', 'no title'],
    ])

    let ids = new Set(dry.tests.map(test => test.id))

    expect(ids.size).toBe(21)
    expect(dry.files).toMatchObject([
      { loadFailed: false, concurrent: true, errors: [] },
    ])
  })

  it.each([
    {
      source: `import { x } from './missing.ts'; import { test } from 'bun:test'; test('a', () => x)`,
      error: "Cannot find module './missing.ts'",
      what: 'cannot be built',
      tests: [],
    },
    {
      source: `import { test } from 'bun:test'; test('a', () => {}); throw new TypeError('at load')`,
      what: 'throws as it loads',
      error: 'at load',
      tests: [],
    },
    {
      source: `import { beforeAll, describe, test } from 'bun:test'
test('a', () => {})
describe('suite', () => { beforeAll(() => { throw new Error('in a hook') }); test('b', () => {}) })`,
      what: 'has a failing suite hook',
      error: 'in a hook',
      tests: ['a'],
    },
    {
      source: `import { describe, test } from 'bun:test'
test('a', () => {})
describe('suite', async () => { await import('./broken.ts') })`,
      what: 'imports a file with two errors in a suite, which the report leaves out',
      files: { 'broken.ts': 'let a = 1\nlet a = 2\nlet b = 1\nlet b = 2\n' },
      error: '"a" has already been declared',
      tests: ['a'],
    },
    {
      source: `import { afterAll, test } from 'bun:test'
test('a', () => {})
afterAll(async () => { setTimeout(() => { throw new Error('stray') }, 1); await Bun.sleep(20) })`,
      what: 'throws after its tests',
      error: 'stray',
      tests: ['a'],
    },
    {
      source: `import { test } from 'bun:test'; test('a', () => {}); test('b', () => { process.exit(0) })`,
      error: 'The test process exited with code 0 before the test file ended.',
      what: 'ends its process in a test',
      tests: [],
    },
    {
      source: `import { test } from 'bun:test'; test('a', () => { process.kill(process.pid, 'SIGKILL') })`,
      error:
        'The test process was stopped by SIGKILL before the test file ended.',
      what: 'is killed in a test',
      tests: [],
    },
    {
      error: 'The test process ended with exit code 4 and ran no test.',
      source: 'process.exitCode = 4',
      what: 'fails without a test',
      tests: [],
    },
    {
      source: `import { test } from 'bun:test'; test.only('a', () => {}); test('b', () => {})`,
      error: 'mootant runs Bun as in CI; remove .only.',
      what: 'has a test with .only',
      tests: [],
    },
  ])(
    'fails the load of a file that $what, and gives the tests of another file',
    async ({ files = {}, source, error, tests }) => {
      let dry = await run({
        'good.test.ts': `import { test } from 'bun:test'; test('good', () => {})`,
        'bad.test.ts': source,
        ...files,
      })

      expect(dry.files).toMatchObject([
        {
          errors: [expect.stringContaining(error)],
          loadFailed: true,
        },
        { loadFailed: false, errors: [] },
      ])
      expect(dry.tests.map(test => test.name)).toStrictEqual([...tests, 'good'])
    },
  )

  it.each([
    {
      source: `import { test } from 'bun:test'; test('a', () => { process.exitCode = 3 })`,
      what: 'sets an exit code',
      command: 'bun test',
      tests: ['a'],
    },
    {
      what: 'has no test that the filter of the command lets through',
      source: `import { test } from 'bun:test'; test('a', () => {})`,
      command: 'bun test -t other',
      tests: [],
    },
    {
      what: 'has no test',
      command: 'bun test',
      source: 'export {}',
      tests: [],
    },
    {
      source: `import { jest, setSystemTime, test } from 'bun:test'
jest.useFakeTimers(); setSystemTime(new Date(0))
test('a', () => { globalThis.Date = undefined })`,
      what: 'takes the clock away',
      command: 'bun test',
      tests: ['a'],
    },
    {
      source: `import { test } from 'bun:test'
test('a', () => { process.emit('exit', 0) })
test('b', () => { Reflect.deleteProperty(globalThis, 'process') })`,
      what: 'emits the exit of its process and takes it away',
      command: 'bun test',
      tests: ['a', 'b'],
    },
  ])('passes a file that $what', async ({ command, source, tests }) => {
    let dry = await run({ 'a.test.ts': source }, command)

    expect(dry.files).toMatchObject([{ loadFailed: false, errors: [] }])
    expect(dry.tests.map(test => test.name)).toStrictEqual(tests)

    let { loadDuration, hookDuration } = dry.files[0]!

    expect(loadDuration + hookDuration).toBeGreaterThan(0)
    expect(loadDuration).toBeGreaterThanOrEqual(0)
    expect(loadDuration).toBeLessThan(10_000)
    expect(hookDuration).toBeLessThan(10_000)
  })

  it.each(['bun:test', 'vitest', '@jest/globals', 'node:test'])(
    'follows the tests of a file that imports from %s, which nobody has to install',
    async name => {
      let root = await createProject({
        'a.test.ts': `
import { describe, it, test } from '${name}'
import { add } from './a.ts'
let check = (sum: number) => { if (add(1, 2) !== sum) throw new Error('wrong sum') }
describe('suite', () => { it('passes', () => check(3)) })
test('fails', async () => { await Promise.resolve(); check(4) })
`,
        'a.ts': 'export let add = (a: number, b: number): number => a + b',
      })
      let { session, files } = await start(root)
      let { switched } = await switchSource(root, 'a.ts')
      files.push(switched)

      let dry = await session.dryRun(
        createDryRunRequest({ related: [switched.file] }),
      )

      expect(listTests(dry)).toStrictEqual([
        ['suite > passes', 'passed', null],
        ['fails', 'failed', 'wrong sum'],
      ])
      expect(
        dry.tests.map(test => test.tries[0]!.covers!.length > 0),
      ).toStrictEqual([true, true])
      expect(dry.served).toStrictEqual([switched.file])
    },
  )

  it('tells what failed the subtests of node:test', async () => {
    let dry = await run({
      'a.test.ts': `
import { test } from 'node:test'
test('a', async t => { await t.test('b', async t => { await t.test('c', () => { throw new Error('expected 3') }) }) })
test('d', async t => { await t.test('e', { timeout: 20 }, () => new Promise(() => {})) })
`,
    })

    expect(dry.tests.map(test => test.tries[0])).toMatchObject([
      { message: 'expected 3', timedOut: false, failed: true },
      {
        message: 'test timed out after 20ms',
        timedOut: true,
        failed: true,
      },
    ])
  })

  it('tells of a source that changed since mootant read it, and of one that a plugin of the project loads by itself', async () => {
    let root = await createProject({
      'setup.ts': `
import { plugin } from 'bun'
import { readFile } from 'node:fs/promises'
plugin({
  name: 'own',
  setup(build) {
    build.onLoad({ filter: /own\\.ts$/ }, async ({ path }) => {
      let bytes = await readFile(path)
      return { contents: bytes.toString(), loader: 'ts' }
    })
  },
})
`,
      'a.test.ts': `
import { expect, test } from 'bun:test'
import { changed } from './changed.ts'
import { own } from './own.ts'
test('a', () => { expect(changed(1) + own(1)).toBe(4) })
`,
      'changed.ts': 'export let changed = (n: number): number => n + 1',
      'own.ts': 'export let own = (n: number): number => n + 1',
      'bunfig.toml': '[test]\npreload = ["./setup.ts"]\n',
    })
    let { session, files } = await start(root)
    let sources = await Promise.all(
      ['changed.ts', 'own.ts'].map(name => switchSource(root, name)),
    )
    files.push(...sources.map(({ switched }) => switched))
    await writeFile(
      path.join(root, 'changed.ts'),
      'export let changed = (n: number): number => 1 + n',
    )

    let dry = await session.dryRun(
      createDryRunRequest({ related: files.map(({ file }) => file) }),
    )

    expect(listTests(dry)).toStrictEqual([['a', 'passed', null]])
    expect(dry).toMatchObject({
      unserved: [
        {
          reason: expect.stringMatching(
            /^a\.test\.ts loads it past mootant/u,
          ) as string,
          file: path.join(root, 'own.ts'),
        },
      ],
      mismatched: [path.join(root, 'changed.ts')],
      outside: [],
      served: [],
    })
  })

  it('leaves a CommonJS module to Bun that a statement names with a dot in its query, so it runs after those that stand first, and switches one that import() names so', async () => {
    let limits = 'exports.limit = Number(process.env.LIMIT ?? 0)'
    let root = await createProject({
      'a.test.ts': `
import { expect, test } from 'bun:test'
import './env.cjs'
import stated from './stated.cjs?v=1.2'
import typed from './typed.ts?v=1.2'
test('a', async () => {
  let { default: called } = await import('./called.cjs?v=1.2')
  expect([stated.limit, typed.limit, called.limit]).toStrictEqual([3, 3, 3])
})
`,
      'typed.ts':
        "import { Limits } from './types.ts'\nlet found: Limits = { limit: Number(process.env.LIMIT ?? 0) }\nexport = found",
      'env.cjs': "process.env.LIMIT = '3'\nmodule.exports = {}",
      'types.ts': 'export interface Limits { limit: number }',
      'stated.cjs': limits,
      'called.cjs': limits,
    })
    let { session, files } = await start(root)
    let sources = await Promise.all(
      ['stated.cjs', 'typed.ts', 'called.cjs'].map(name =>
        switchSource(root, name),
      ),
    )
    files.push(...sources.map(({ switched }) => switched))

    let dry = await session.dryRun(
      createDryRunRequest({ related: files.map(({ file }) => file) }),
    )

    expect(listTests(dry)).toStrictEqual([['a', 'passed', null]])
    expect(dry).toMatchObject({
      unserved: ['stated.cjs', 'typed.ts'].map(name => ({
        reason: expect.stringMatching(
          /^a\.test\.ts loads it past mootant/u,
        ) as string,
        file: path.join(root, name),
      })),
      served: [path.join(root, 'called.cjs')],
      mismatched: [],
      outside: [],
    })
  })

  it('leaves the tests what an .env file sets or makes of the marks of a CI', async () => {
    let dry = await run({
      'a.test.ts': `
import { expect, test } from 'bun:test'
test('a', () => { expect(process.env).toMatchObject({ CONTINUOUS_INTEGRATION: 'off', STAGE: 'off' }) })
`,
      '.env': `CONTINUOUS_INTEGRATION=off\nSTAGE=\${CONTINUOUS_INTEGRATION:-local}\n`,
    })

    expect(listTests(dry)).toStrictEqual([['a', 'passed', null]])
  })

  it('leaves the first CommonJS module of a test the place of the main one, which Bun gives it', async () => {
    let dry = await run({
      'a.test.ts': `
import { expect, test } from 'bun:test'
import first from './first.cjs'
test('a', () => { expect(first).toStrictEqual({ parent: null, id: '.' }) })
`,
      'first.cjs': 'module.exports = { parent: module.parent, id: module.id }',
    })

    expect(listTests(dry)).toStrictEqual([['a', 'passed', null]])
  })

  it('counts the mutants of a source that one test loads past mootant as run outside, though another test loads it switched', async () => {
    let root = await createProject({
      'past.test.ts': `${loadPastMootant('own.ts')}import { test } from 'bun:test'; test('past', async () => { (await loadPast()).own(1) })`,
      'a.test.ts': `import { test } from 'bun:test'; import { own } from './own.ts'; test('a', () => { own(1) })`,
      'own.ts': 'export let own = (n: number): number => n + 1',
    })
    let { session, files } = await start(root)
    let { switched, mutants } = await switchSource(root, 'own.ts')
    files.push(switched)

    let dry = await session.dryRun(
      createDryRunRequest({ related: [switched.file] }),
    )

    expect(dry).toMatchObject({
      outside: mutants.map(mutant => mutant.id).toSorted(),
      served: [switched.file],
      unserved: [],
    })
    await expect(session.close()).resolves.toMatchObject([
      {
        message: expect.stringMatching(
          /^past\.test\.ts loads own\.ts past mootant/u,
        ) as string,
        code: 'never-served',
      },
    ])
  })

  it('warns of the sources that load in processes and workers of the tests, where it switches nothing, but not in a run of chosen files', async () => {
    let root = await createProject({
      'a.test.ts': `
import { expect, test } from 'bun:test'
import { Worker as NodeWorker } from 'node:worker_threads'
import { execFileSync } from 'node:child_process'
import { own } from './own.ts'
let bun = process.execPath
let ask = (worker: any): Promise<string> => new Promise(resolve => {
  if (worker.on) worker.on('message', resolve)
  else worker.onmessage = (event: any) => resolve(event.data)
}).finally(() => worker.terminate())
test('own', () => { expect(own).toBe('own') })
test('Bun.spawn', async () => { expect(await new Response(Bun.spawn([bun, 'a.ts']).stdout).text()).toBe('a') })
test('Bun.spawnSync', () => { expect(Bun.spawnSync({ cmd: [bun, 'b.ts'] }).stdout.toString()).toBe('b') })
test('Bun.$', async () => { expect(await Bun.$\`\${bun} c.ts\`.text()).toBe('c') })
test('node:child_process', () => { expect(execFileSync(bun, ['d.ts']).toString()).toBe('d') })
test('Worker', async () => { expect(await ask(new Worker('./e.ts'))).toBe('e') })
test('node:worker_threads', async () => { expect(await ask(new NodeWorker('./f.ts'))).toBe('f') })
test('variables', () => {
  let names = Object.keys(JSON.parse(Bun.spawnSync([bun, '-p', 'JSON.stringify(process.env)']).stdout.toString()))
  expect(names.filter(name => name.startsWith('MOOTANT_') && name !== 'MOOTANT_CHILD')).toEqual([])
  expect(process.env.BUN_OPTIONS).toBeUndefined()
})
`,
      ...Object.fromEntries(
        ['a', 'b', 'c', 'd'].map(name => [
          `${name}.ts`,
          `process.stdout.write('${name}' as string)`,
        ]),
      ),
      'f.ts': `import { parentPort } from 'node:worker_threads'; import './g.ts?fresh=0.5'; parentPort!.postMessage('f')`,
      'own.ts': `export let own = 'own' as string`,
      'g.ts': `export let hidden = 'g' as string`,
      'e.ts': `self.postMessage('e' as string)`,
    })
    let names = ['own', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map(
      name => `${name}.ts`,
    )
    let sessions = await Promise.all([start(root), start(root)])
    let sources = await Promise.all(names.map(name => switchSource(root, name)))
    let files = sources.map(({ switched }) => switched)
    let requests = [
      createDryRunRequest({ related: files.map(({ file }) => file) }),
      createDryRunRequest({
        files: [{ file: path.join(root, 'a.test.ts'), project: '' }],
      }),
    ]
    let runs = await Promise.all(
      sessions.map(async ({ files: given, session }, index) => {
        given.push(...files)
        let { tests } = await session.dryRun(requests[index]!)
        return {
          failed: tests.filter(({ tries }) => tries[0]!.failed),
          warnings: await session.close(),
          count: tests.length,
        }
      }),
    )

    expect(runs).toStrictEqual([
      {
        warnings: [
          {
            message:
              'mootant cannot switch mutants in processes and workers that tests start. 7 mutated files run there, so a survivor or a mutant without coverage in them may be false: a.ts (a.test.ts), b.ts (a.test.ts), c.ts (a.test.ts), d.ts (a.test.ts), e.ts (a.test.ts) and 2 more.',
            code: 'unswitched-child',
            severity: 'warning',
            column: null,
            line: null,
            file: null,
          },
        ],
        failed: [],
        count: 8,
      },
      { warnings: [], failed: [], count: 8 },
    ])
  })

  it.each([
    ['bun test --parallel=2', ['1 1 1 1', '2 2 2 2']],
    ['bun test', ['none none 1 1', 'none none 1 1']],
  ])(
    'gives each process the numbers that Bun gives its own, with %s',
    async (command, names) => {
      let source = `
import { test } from 'bun:test'
let names = ['BUN_TEST_WORKER_ID', 'JEST_WORKER_ID', 'VITEST_POOL_ID', 'VITEST_WORKER_ID']
test(names.map(name => process.env[name] ?? 'none').join(' '), () => {})
`
      let dry = await run({ 'a.test.ts': source, 'b.test.ts': source }, command)

      expect(dry.tests.map(test => test.name)).toStrictEqual(names)
    },
  )

  it('runs the tests again without a source whose switched text breaks them', async () => {
    let root = await createProject({
      'a.test.ts': `import { test } from 'bun:test'; import { a } from './a.ts'; import { b } from './b.ts'; test('a', () => a + b)`,
      'a.ts': 'export let a = 1 + 1',
      'b.ts': 'export let b = 2 + 2',
    })
    let { session, files } = await start(root)
    let [broken, sound] = await Promise.all(
      ['a.ts', 'b.ts'].map(name => switchSource(root, name)),
    )
    files.push(
      { ...broken!.switched, switched: 'export let = 1' },
      sound!.switched,
    )
    let request = createDryRunRequest({
      related: files.map(({ file }) => file),
    })
    let first = await session.dryRun(request)
    files.shift()
    let second = await session.dryRun(request)

    expect(first).toMatchObject({ files: [{ loadFailed: true }], tests: [] })
    expect(second).toMatchObject({
      files: [{ loadFailed: false, errors: [] }],
      served: [sound!.switched.file],
      tests: [{ name: 'a' }],
    })
  })

  it('works beside a simulated browser, whose globals are accessors', async () => {
    let root = await createProject({
      'node_modules/happy-dom/index.js': `
export class Window {
  constructor() {
    for (let name of Object.getOwnPropertyNames(globalThis)) this[name] = globalThis[name]
    this.fetch = async url => 'window got ' + url
  }
}
`,
      'a.test.ts': `
import { expect, test } from 'bun:test'
import { a } from './a.ts'
test('a', async () => { expect(await fetch('/' + a)).toBe('window got /2') })
`,
      'node_modules/happy-dom/package.json': JSON.stringify({
        name: 'happy-dom',
        main: 'index.js',
        type: 'module',
      }),
      'bunfig.toml': '[test]\nenvironment = "happy-dom"\n',
      'a.ts': 'export let a = 1 + 1',
    })
    let { session, files } = await start(root)
    let { switched } = await switchSource(root, 'a.ts')
    files.push(switched)

    await expect(
      session.dryRun(createDryRunRequest({ related: [switched.file] })),
    ).resolves.toMatchObject({
      tests: [{ tries: [{ failed: false }], name: 'a' }],
      served: [switched.file],
    })
  })

  it.each([
    {
      message:
        'The test process of a.test.ts exited with code 1 before mootant set up its module hooks. Bun says: error: no window here',
      environment: `throw new Error('no window here')`,
    },
    {
      environment: `
import '../../a.ts'
export class Window {
  constructor() {
    for (let name of Object.getOwnPropertyNames(globalThis)) this[name] = globalThis[name]
  }
}
`,
      message:
        'a.ts loads before mootant in a.test.ts, so mootant cannot switch its mutants.',
    },
  ])(
    'stops when the environment of the tests comes in the way of the preload: $message',
    async ({ environment, message }) => {
      let root = await createProject({
        'node_modules/happy-dom/package.json': JSON.stringify({
          name: 'happy-dom',
          main: 'index.js',
          type: 'module',
        }),
        'a.test.ts': `import { test } from 'bun:test'; import './a.ts'; test('a', () => {})`,
        'bunfig.toml': '[test]\nenvironment = "happy-dom"\n',
        'node_modules/happy-dom/index.js': environment,
        'a.ts': 'export let a = 1 + 1',
      })
      let { session, files } = await start(root)
      let { switched } = await switchSource(root, 'a.ts')
      files.push(switched)

      await expect(
        session.dryRun(createDryRunRequest({ related: [switched.file] })),
      ).rejects.toThrow(message)
    },
  )

  it.each([
    ['bun test -x', "error: Invalid Argument '-x'"],
    ['bun test --timeout=abc', 'error: Invalid --timeout: "abc"'],
  ])(
    'passes on what Bun says against the flags of %s',
    async (command, words) => {
      let root = await createProject({
        'a.test.ts': `import { test } from 'bun:test'; test('a', () => {})`,
      })
      let { session } = await start(root, { command })

      await expect(
        session.dryRun(createDryRunRequest({ files: null })),
      ).rejects.toThrow(
        `The test process of a.test.ts exited with code 1 before mootant set up its module hooks. Bun says: ${words}`,
      )
    },
  )

  it.each([
    {
      message:
        '"waits forever" in a.test.ts did not finish, and its worker was stopped after 0.5 s, not counting the limits of its hooks.',
      source: `import { test } from 'bun:test'; test('waits forever', () => new Promise(resolve => setInterval(() => {}, 100)), 0)`,
    },
    {
      message: `"loops" in a.test.ts did not finish, and its worker was stopped after 0.5 s plus the test's own limit of 100 ms, not counting the limits of its hooks; if it needs longer, raise that limit.`,
      source: `import { test } from 'bun:test'; test('loops', () => { for (;;) {} }, 100)`,
    },
    {
      message:
        'a.test.ts did not finish loading or its suite hooks, and its worker was stopped after 3 s, not counting the limits of hooks.',
      source: `import { test } from 'bun:test'; test('a', () => {}); for (;;) {}`,
    },
  ])(
    'stops on a file that hangs without mutants: $message',
    async ({ message, source }) => {
      let root = await createProject({
        'a.ts': 'export let a = 1 + 1',
        'a.test.ts': source,
      })

      await expect(
        runMutants({
          builtIns: createBuiltIns(
            'bun',
            shortenDryRuns(bunAdapter(), { file: 3000, test: 500 }),
          ),
          paths: ['a.ts'],
          concurrency: 1,
          cache: false,
          cwd: root,
        }),
      ).rejects.toThrow(`Tests hang without mutants: ${message}`)
    },
  )

  it.each<{
    files: Record<string, string>
    message: string
    command: string
    what: string
  }>([
    {
      message:
        "c.test.ts fails when mootant runs it alone, but passes in the project's whole run. Such a file may need another test file",
      what: 'names the file that passes only after another one',
      command: 'bun test',
      files: {},
    },
    {
      message:
        'Tests fail without mutants; fix them first (1 test):\n  c.test.ts > c: expect(received).toBe(expected)',
      what: 'gives the messages of a file that needs another one where each has globals of its own',
      command: 'bun test --isolate',
      files: {},
    },
    {
      message:
        'Tests fail without mutants; fix them first (3 test files):\n  a.test.ts: fails outside its tests: no database\n  b.test.ts: fails outside its tests: no database\n  c.test.ts: fails outside its tests: no database',
      files: {
        'setup.ts': `import { beforeAll } from 'bun:test'; beforeAll(() => { throw new Error('no database') })`,
        'bunfig.toml': '[test]\npreload = "./setup.ts"\n',
      },
      what: 'gives the message of a hook of a preload, which fails in the whole run with the first file only',
      command: 'bun test',
    },
  ])('$what: $command', async ({ command, message, files }) => {
    let root = await createProject(
      {
        ...files,
        'c.test.ts': `import { expect, test } from 'bun:test'; import { a } from './a.ts'; test('c', () => { expect(globalThis.left).toBe(a) })`,
        'b.test.ts': `import { test } from 'bun:test'; globalThis.left = 2; test('b', () => { process.chdir('/') })`,
        'a.ts': 'export let a = 1 + 1',
        'a.test.ts': '',
      },
      { scripts: { test: command } },
    )

    await expect(
      runMutants({
        builtIns: createBuiltIns('bun', bunAdapter()),
        paths: ['a.ts'],
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(message)
  })

  it('stops with the messages of the tests and files that fail without mutants', async () => {
    let root = await createProject({
      'a.test.ts': `import { expect, test } from 'bun:test'; import { a } from './a.ts'; test('a', () => { expect(a).toBe(3) })`,
      'b.test.ts': `import './a.ts'; import './b.ts'`,
      'a.ts': 'export let a = 1 + 1',
    })

    await expect(
      runMutants({
        builtIns: createBuiltIns('bun', bunAdapter()),
        paths: ['a.ts'],
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      /^Tests fail without mutants; fix them first \(1 test, 1 test file\):\n {2}b\.test\.ts: fails outside its tests: Cannot find module '\.\/b\.ts'.*\n {2}a\.test\.ts > a: expect\(received\)\.toBe\(expected\)$/u,
    )
  })
})
