/* Cspell:words getpid libc */

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdir, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'
import path from 'node:path'

import { writeTimeoutConfig } from '../../helpers/write-timeout-config'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { createBunScope } from '../../helpers/create-bun-scope'
import { getBunBinary } from '../../helpers/get-bun-binary'
import { bunAdapter } from '../../../adapters/bun/index'
import { runMutants } from '../../../core/run-mutants'

/**
 * What the test files of the rows import.
 */
const HEAD = `
import { expect, test } from 'bun:test'
import { value } from '../src/value.ts'
`

/**
 * Test file whose test always calls the source, but kills the one mutant only
 * when the variable `LEVEL` is `full`.
 */
const STRICT = `${HEAD}
test('strict', () => {
  let seen = value()
  if (process.env.LEVEL === 'full') expect(seen).toBe('a')
})
`

/**
 * A project before and after a change.
 */
interface Case {
  /**
   * Test commands of the two runs, when not the one of the project.
   */
  commands?: [string, string]

  /**
   * What the file of its test imports besides.
   */
  imports?: string

  /**
   * What the project has besides before the first run.
   */
  before?: Change

  /**
   * What changes before the second run.
   */
  after?: Change

  /**
   * What its test does before it calls the source.
   */
  body?: string
}

/**
 * What a project has besides, or what changes in it before a run.
 */
interface Change {
  /**
   * Contents of files by path, null for one that goes away.
   */
  files?: Record<string, string | null>

  /**
   * Variables of mootant's process.
   */
  env?: Record<string, string>

  /**
   * Statement that Bun runs on the database `a.db`.
   */
  sql?: string
}

/**
 * What a run of the mutants of a project did.
 */
interface CachedRun {
  /**
   * Verdict of each mutant.
   */
  statuses: string[]

  /**
   * Number of isolated units that ran.
   */
  units: number

  /**
   * Number of dry runs.
   */
  dry: number
}

/**
 * Projects and sessions of the current test, which `cleanUp` removes and
 * closes.
 */
let { clearVariables, createProject, cleanUp } = createBunScope()

/**
 * Makes a change, then waits past the millisecond of it, since files modified
 * in the millisecond a run starts count as changed during it.
 *
 * @param root - Root of the project.
 * @param change - What to change.
 */
async function apply(root: string, change: Change): Promise<void> {
  let { env: environment = {}, files = {}, sql } = change
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      let file = path.join(root, name)
      if (text === null) {
        await rm(file)
        return
      }
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, text)
    }),
  )
  for (let [name, value] of Object.entries(environment)) {
    vi.stubEnv(name, value)
  }
  if (sql !== undefined) {
    let code = `new (require('bun:sqlite').Database)('a.db').run(${JSON.stringify(sql)})`
    execFileSync(getBunBinary(), ['-e', code], { timeout: 10_000, cwd: root })
  }
  await setTimeout(5)
}

/**
 * Runs the mutants of `src` with two workers.
 *
 * @param root - Root of the project.
 * @param options - How to run them.
 * @param options.command - Test command, when not the one of the project.
 * @param options.cache - Whether the run uses the cache.
 * @returns What the run did.
 */
async function run(
  root: string,
  options: { command?: string; cache?: boolean } = {},
): Promise<CachedRun> {
  let { cache = true, command } = options
  let units = 0
  let { results, runs } = await runMutants({
    onProgress: event => {
      if (event.kind === 'run-start' && event.run === 'isolated') {
        units += event.units
      }
    },
    builtIns: createBuiltIns('bun', bunAdapter({ command })),
    paths: ['src'],
    concurrency: 2,
    cwd: root,
    cache,
  })
  return {
    statuses: results.map(({ status }) => status),
    dry: runs.dry ?? 0,
    units,
  }
}

/**
 * Creates a project with one source, whose one mutant survives a test without
 * an assertion.
 *
 * @param input - What its test does, and what it has besides.
 * @returns Root of the project.
 */
async function createCacheProject({
  imports = '',
  before = {},
  body = '',
}: Pick<Case, 'imports' | 'before' | 'body'>): Promise<string> {
  let root = await createProject({
    'test/value.test.ts': `${HEAD}${imports}
test('calls', async () => {
  ${body}
  value()
})
`,
    'src/value.ts': "export let value = (): string => 'a'\n",
  })
  await writeTimeoutConfig(root)
  await apply(root, before)
  return root
}

describe('bunAdapter', { timeout: 60_000 }, () => {
  beforeEach(clearVariables)

  afterEach(cleanUp)

  it('reuses every verdict and the dry run of an unchanged project, with the verdicts of a run without the cache', async () => {
    let root = await createProject({
      'test/age.test.ts': `
import { expect, test } from 'bun:test'
import { isAdult } from '../src/age.ts'
test('tells an adult', () => { expect(isAdult(18)).toBe(true); expect(isAdult(17)).toBe(false) })
`,
      'test/size.test.ts': `
import { expect, test } from 'bun:test'
import { isBig } from '../src/size.ts'
test('tells a big one', () => { expect(isBig(20)).toBe(true) })
`,
      'src/size.ts': 'export let isBig = (size: number) => size > 10\n',
      'src/age.ts': 'export let isAdult = (age: number) => age >= 18\n',
    })
    await writeTimeoutConfig(root)
    await setTimeout(5)
    let first = await run(root)
    let second = await run(root)
    let fresh = await run(root, { cache: false })

    expect(first.units).toBeGreaterThan(1)
    expect(new Set(first.statuses)).toStrictEqual(
      new Set(['Survived', 'Killed']),
    )
    expect(second).toStrictEqual({ statuses: first.statuses, units: 0, dry: 0 })
    expect(fresh).toStrictEqual(first)
  })

  it.each<[string, Case]>([
    [
      'a file that Bun.file reads',
      {
        body: "await Bun.file('data.txt').text()",
        before: { files: { 'data.txt': '1' } },
        after: { files: { 'data.txt': '2' } },
      },
    ],
    [
      'a folder that a scan of Bun.Glob walks',
      {
        body: "[...new Bun.Glob('docs/**/*.md').scanSync()]",
        before: { files: { 'docs/a.md': '' } },
        after: { files: { 'docs/b.md': '' } },
      },
    ],
    [
      'a folder of a router',
      {
        body: "new Bun.FileSystemRouter({ style: 'nextjs', dir: 'pages' })",
        before: { files: { 'pages/a.ts': '' } },
        after: { files: { 'pages/b.ts': '' } },
      },
    ],
    [
      'a file snapshot',
      {
        body: "try { expect('1').toMatchFileSnapshot('./shot.txt') } catch {}",
        before: { files: { 'test/shot.txt': '1' } },
        after: { files: { 'test/shot.txt': '2' } },
      },
    ],
    [
      'a database of bun:sqlite',
      {
        body: "new Database('a.db', { readonly: true }).query('select * from t').all()",
        imports: "import { Database } from 'bun:sqlite'",
        after: { sql: 'insert into t values (1)' },
        before: { sql: 'create table t (a)' },
      },
    ],
    [
      'a database of node:sqlite',
      {
        body: "new DatabaseSync('a.db', { readOnly: true }).prepare('select * from t').all()",
        imports: "import { DatabaseSync } from 'node:sqlite'",
        after: { sql: 'insert into t values (1)' },
        before: { sql: 'create table t (a)' },
      },
    ],
    [
      'a variable that a test reads through Bun.env',
      { after: { env: { LEVEL: 'full' } }, body: 'void Bun.env.LEVEL' },
    ],
    [
      'a variable that a module reads through the Bun of another module',
      {
        before: {
          files: {
            'level.ts': `
import { runtime } from './runtime.ts'
export let level = () => runtime.env.LEVEL
`,
            'runtime.ts': 'export let runtime = Bun\n',
          },
        },
        imports: "import { level } from '../level.ts'",
        after: { env: { LEVEL: 'full' } },
        body: 'level()',
      },
    ],
    [
      'a file that a test only looks for with require.resolve',
      {
        body: "try { require.resolve('../data.json') } catch {}",
        before: { files: { 'data.json': '{}' } },
        after: { files: { 'data.json': null } },
      },
    ],
    [
      'the main module that the package.json of a folder gives require.resolve',
      {
        before: {
          files: {
            'feature/package.json': '{ "main": "a.js" }',
            'feature/a.js': '',
            'feature/b.js': '',
          },
        },
        after: { files: { 'feature/package.json': '{ "main": "b.js" }' } },
        body: "require.resolve('../feature')",
      },
    ],
    [
      'a variable that a file with an extension of the project reads',
      {
        before: {
          files: {
            'level.custom': 'export let level = (): unknown => Bun.env.LEVEL',
            'bunfig.toml': '[loader]\n".custom" = "ts"\n',
          },
        },
        imports: "import { level } from '../level.custom'",
        after: { env: { LEVEL: 'full' } },
        body: 'level()',
      },
    ],
    [
      'a variable that a text file reads which the config takes for code',
      {
        before: {
          files: {
            'level.txt': 'export let level = (): unknown => Bun.env.LEVEL',
            'bunfig.toml': '[loader]\n".txt" = "ts"\n',
          },
        },
        imports: "import { level } from '../level.txt'",
        after: { env: { LEVEL: 'full' } },
        body: 'level()',
      },
    ],
    [
      'a missing file that a test looks for with Bun.resolveSync',
      {
        body: "try { Bun.resolveSync('./data', process.cwd()) } catch {}",
        after: { files: { 'data.json': '{}' } },
      },
    ],
    [
      'the file that a package gives require alone',
      {
        before: {
          files: {
            'node_modules/pkg/package.json': JSON.stringify({
              exports: { require: './require.cjs', import: './import.mjs' },
              name: 'pkg',
            }),
            'node_modules/pkg/require.cjs': '',
            'node_modules/pkg/import.mjs': '',
          },
        },
        after: { files: { 'node_modules/pkg/require.cjs': null } },
        body: "try { require.resolve('pkg') } catch {}",
      },
    ],
    [
      'a variable that a test reads through import.meta.env',
      { body: 'void import.meta.env.LEVEL', after: { env: { LEVEL: 'full' } } },
    ],
    [
      'SCREWDRIVER, which mootant sets for its processes,',
      {
        after: { env: { SCREWDRIVER: 'true' } },
        body: 'void process.env.SCREWDRIVER',
      },
    ],
    [
      'a variable that a worker gets',
      {
        body: `
let worker = new Worker(new URL('./worker.ts', import.meta.url).href)
await new Promise(resolve => { worker.onmessage = resolve })
worker.terminate()
`,
        before: {
          files: { 'test/worker.ts': "postMessage(process.env.LEVEL ?? '')" },
          env: { LEVEL: 'fast' },
        },
        after: { env: { LEVEL: 'full' } },
      },
    ],
    [
      'a variable that a process gets',
      {
        body: "Bun.spawnSync(['/bin/sh', '-c', 'echo $LEVEL'])",
        before: { env: { LEVEL: 'fast' } },
        after: { env: { LEVEL: 'full' } },
      },
    ],
    [
      'the names of the variables that a test lists',
      { after: { env: { LEVEL: 'full' } }, body: 'Object.keys(process.env)' },
    ],
    ['a variable that Bun reads', { after: { env: { FORCE_COLOR: '1' } } }],
    [
      'the snapshot file of a test file',
      {
        after: {
          files: {
            'test/__snapshots__/value.test.ts.snap':
              '// Bun Snapshot v1, https://bun.sh/docs/test/snapshots\n',
          },
        },
      },
    ],
    [
      'the bunfig.toml',
      { after: { files: { 'bunfig.toml': '[test]\ntimeout = 9000\n' } } },
    ],
    [
      'the jsconfig.json of a folder',
      { after: { files: { 'src/jsconfig.json': '{}' } } },
    ],
    [
      'the tsconfig.json of a folder',
      { after: { files: { 'test/tsconfig.json': '{}' } } },
    ],
    [
      'the package.json of a folder',
      { after: { files: { 'test/package.json': '{}' } } },
    ],
    [
      'a file of --env-file',
      {
        commands: ['bun test --env-file=a.env', 'bun test --env-file=a.env'],
        before: { files: { 'a.env': 'LEVEL=fast\n' } },
        after: { files: { 'a.env': 'LEVEL=full\n' } },
      },
    ],
    [
      'a flag of the command',
      { commands: ['bun test --timeout=7000', 'bun test --timeout=8000'] },
    ],
  ])('runs the units again once %s changes', async (_what, input) => {
    let { commands = [], after = {} } = input
    let [command, later] = commands
    let root = await createCacheProject(input)
    let first = await run(root, { command })
    await apply(root, after)
    let second = await run(root, { command: later })

    expect(first).toStrictEqual({ statuses: ['Survived'], units: 1, dry: 1 })
    expect(second).toStrictEqual(first)
    await expect(run(root, { command: later })).resolves.toMatchObject({
      units: 0,
      dry: 0,
    })
  })

  it('reuses the verdicts of a test that looks for a missing module where mootant makes its temporary files', async () => {
    let temporary = await createProject({})
    let file = path.join(temporary, 'missing')
    let root = await createCacheProject({
      body: `try { require.resolve(${JSON.stringify(file)}) } catch {}`,
    })
    vi.stubEnv('TMPDIR', temporary)
    let first = await run(root)
    let second = await run(root)

    expect(first).toStrictEqual({ statuses: ['Survived'], units: 1, dry: 1 })
    expect(second).toStrictEqual({ ...first, units: 0, dry: 0 })
  })

  it('runs the units again once a file outside the project is there whose absence a test saw', async () => {
    let file = path.join(await createProject({}), 'data.txt')
    let root = await createCacheProject({
      body: `await Bun.file(${JSON.stringify(file)}).exists()`,
    })
    let first = await run(root)
    await writeFile(file, '')
    await setTimeout(5)
    let second = await run(root)

    expect(first).toStrictEqual({ statuses: ['Survived'], units: 1, dry: 1 })
    expect(second).toStrictEqual(first)
  })

  it.each<[string, Case]>([
    ['a variable', { after: { env: { LEVEL: 'full' } } }],
    [
      'the .env file',
      {
        before: { files: { '.env': 'LEVEL=fast\n' } },
        after: { files: { '.env': 'LEVEL=full\n' } },
      },
    ],
    [
      'a file that a preload loads',
      {
        before: {
          files: {
            'setup.ts': `
import { level } from './level.ts'
process.env.LEVEL = level
`,
            'bunfig.toml': '[test]\npreload = "./setup.ts"\n',
            'level.ts': "export let level = 'fast'\n",
          },
        },
        after: { files: { 'level.ts': "export let level = 'full'\n" } },
      },
    ],
  ])(
    'gives the verdict that holds once %s makes a test strict',
    async (_what, { after = {}, ...input }) => {
      let root = await createCacheProject(input)
      await apply(root, { files: { 'test/strict.test.ts': STRICT } })
      let first = await run(root)
      await apply(root, after)
      let second = await run(root)

      expect([first.statuses, second.statuses]).toStrictEqual([
        ['Survived'],
        ['Killed'],
      ])
    },
  )

  it.each<[string, Case]>([
    [
      'a file that no test reads',
      {
        before: { files: { 'data.txt': '1' } },
        after: { files: { 'data.txt': '2' } },
      },
    ],
    [
      'a folder that a scan of Bun.Glob does not walk',
      {
        body: "[...new Bun.Glob('docs/**/*.md').scanSync()]",
        before: { files: { 'docs/a.md': '' } },
        after: { files: { 'other/b.md': '' } },
      },
    ],
    [
      'a file that a test writes before it reads it',
      {
        body: "await Bun.write('out.txt', String(Math.random())); await Bun.file('out.txt').text()",
        after: { files: { 'out.txt': 'before' } },
      },
    ],
    [
      'a file that a test only writes, through Bun.file,',
      {
        body: "await Bun.write(Bun.file('out.txt'), String(Math.random()))",
        after: { files: { 'out.txt': 'before' } },
        before: { files: { 'out.txt': '' } },
      },
    ],
    [
      'a folder below the ones that a pattern names',
      {
        body: "[...new Bun.Glob('*.md').scanSync()]",
        before: { files: { 'docs/a.md': '' } },
        after: { files: { 'docs/b.md': '' } },
      },
    ],
    ['a variable that no test reads', { after: { env: { LEVEL: 'full' } } }],
    [
      'the value of a variable whose name a test lists',
      {
        before: { env: { LEVEL: 'fast' } },
        after: { env: { LEVEL: 'full' } },
        body: 'Object.keys(process.env)',
      },
    ],
    [
      'the number of the CI run, which a test lists with all variables,',
      {
        before: { env: { GITHUB_RUN_ID: '1', CI: 'true' } },
        after: { env: { GITHUB_RUN_ID: '2' } },
        body: 'JSON.stringify(process.env)',
      },
    ],
  ])('keeps the verdicts when %s changes', async (_what, input) => {
    let { after = {} } = input
    let root = await createCacheProject(input)
    let first = await run(root)
    await apply(root, after)

    expect(first).toMatchObject({ statuses: ['Survived'], units: 1 })
    await expect(run(root)).resolves.toMatchObject({
      statuses: ['Survived'],
      units: 0,
    })
  })

  it.each<[string, Case]>([
    [
      'Bun.build',
      { body: "await Bun.build({ entrypoints: ['src/value.ts'] })" },
    ],
    [
      'a native library',
      {
        body: "dlopen(process.platform === 'darwin' ? 'libSystem.B.dylib' : 'libc.so.6', { getpid: { returns: 'i32' } })",
        imports: "import { dlopen } from 'bun:ffi'",
      },
    ],
    [
      'a server that gives a folder',
      {
        body: "await Bun.serve({ routes: { '/*': { dir: 'public' } }, port: 0 }).stop()",
        before: { files: { 'public/a.txt': '' } },
      },
    ],
    [
      'import.meta.glob',
      { body: "Object.keys(import.meta.glob('../src/*.ts'))" },
    ],
    [
      'import.meta.glob behind a comment',
      { body: "Object.keys(import.meta /* sources */ .glob('../src/*.ts'))" },
    ],
    [
      'import.meta.glob in an installed package',
      {
        before: {
          files: {
            'node_modules/pkg/package.json':
              '{ "name": "pkg", "type": "module", "exports": "./index.js" }',
            'node_modules/pkg/index.js':
              "export let list = () => import.meta.glob('../../src/*.ts')",
          },
        },
        imports: "import { list } from 'pkg'",
        body: 'list()',
      },
    ],
    [
      'an HTML page',
      {
        before: { files: { 'page.html': '<p>text</p>' } },
        body: "await import('../page.html')",
      },
    ],
    [
      'a macro',
      {
        imports: "import { make } from '../macro.ts' with { type: 'macro' }",
        before: { files: { 'macro.ts': 'export let make = () => 1\n' } },
        body: 'make()',
      },
    ],
    [
      'macros of the bunfig.toml',
      {
        before: {
          files: {
            'bunfig.toml': '[macros]\nmade = { make = "./macro.ts" }\n',
          },
        },
      },
    ],
  ])(
    'stores no verdict of a test file with %s, as mootant cannot tell what it read',
    async (_what, input) => {
      let root = await createCacheProject(input)
      let first = await run(root)

      expect(first).toStrictEqual({ statuses: ['Survived'], units: 1, dry: 1 })
      await expect(run(root)).resolves.toStrictEqual(first)
    },
  )
})
