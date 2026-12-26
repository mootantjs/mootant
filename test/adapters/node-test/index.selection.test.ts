import {
  beforeEach,
  afterEach,
  beforeAll,
  describe,
  afterAll,
  expect,
  it,
  vi,
} from 'vitest'
import {
  writeFile,
  realpath,
  readFile,
  symlink,
  mkdtemp,
  mkdir,
  rm,
} from 'node:fs/promises'
import { execFileSync, execSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { RunResult } from '../../../types/run/run-result'

import { createWorkDirectory } from '../../../core/run/create-work-directory'
import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { nodeTestAdapter } from '../../../adapters/node-test/index'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { buildPreload } from '../../helpers/build-preload'
import { runMutants } from '../../../core/run-mutants'

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/node-test/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

/**
 * Node binary of the test processes: `MOOTANT_TEST_NODE` when set, such as an
 * older Node, else the one running the tests.
 */
let node = process.env['MOOTANT_TEST_NODE'] ?? process.execPath

/**
 * Whether scripts run in cmd.exe, which hands globs to node:test as they are
 * and sets no variable before a command.
 */
let windows = process.platform === 'win32'

/**
 * Major version of that Node binary.
 */
let major = Number.parseInt(
  execFileSync(node, ['-p', 'process.versions.node'], { encoding: 'utf8' }),
)

/**
 * Dependencies of mootant, whose tsx the projects use.
 */
let modules = path.resolve(import.meta.dirname, '../../../node_modules')

/**
 * Settings that keep npm from the network and from files in the home folder.
 */
const QUIET_NPM = {
  NPM_CONFIG_UPDATE_NOTIFIER: 'false',
  NPM_CONFIG_LOGS_MAX: '0',
}

/**
 * Folder of the current test, with the project in `project`.
 */
let directory = ''

/**
 * Root of the project of the current test.
 */
let root = ''

/**
 * A module that adds two quantities.
 */
const SOURCE = `export function add(left, right) {
  return left + right
}
`

/**
 * Executes the test files that mootant finds, without mutants.
 *
 * @returns True, or false when mootant stops as it cannot tell the files.
 */
async function runDry(): Promise<boolean> {
  let work = await createWorkDirectory()
  try {
    let session = await nodeTestAdapter({ node }).start({
      workDirectory: work.path,
      concurrency: 1,
      files: [],
      root,
    })
    let { files } = await session.dryRun(createDryRunRequest({}))
    await session.close()

    expect(files.filter(file => file.loadFailed)).toStrictEqual([])

    return true
  } catch (error) {
    expect(String(error)).toContain('nodeTestAdapter({ files })')

    return false
  } finally {
    await work.remove()
  }
}

/**
 * Writes a test file that adds two numbers with `src/add.js`.
 *
 * @param file - Path relative to the project.
 * @param numbers - The numbers: with a 0 at the end, a mutant that only gives
 *   the first of them passes.
 */
async function writeTest(
  file: string,
  numbers: [left: number, right: number],
): Promise<void> {
  let source = path.join(root, 'src/add.js')
  let target = path.join(root, file)
  let folder = await realpath(path.dirname(target))
  await writeFile(
    target,
    `import { strictEqual } from 'node:assert'
import { test } from 'node:test'
import { add } from '${path.relative(folder, source).replaceAll('\\', '/')}'

test('adds', () => strictEqual(add(${numbers.join(', ')}), ${numbers[0] + numbers[1]}))
`,
  )
}

/**
 * Runs the test script as a package manager does: in the shell of the platform,
 * with the binaries of mootant's own dependencies.
 *
 * @param script - Text of the script.
 * @returns Whether it succeeds.
 */
function passes(script: string): boolean {
  let folders = [
    path.dirname(node),
    path.join(modules, '.bin'),
    process.env['PATH'],
  ]
  try {
    execSync(script, {
      env: {
        ...process.env,
        PATH: folders.join(path.delimiter),
        ...QUIET_NPM,
      },
      timeout: 30_000,
      stdio: 'ignore',
      cwd: root,
    })
    return true
  } catch {
    return false
  }
}

/**
 * Runs the mutants of `src` with the test script of the project.
 *
 * @param cache - Whether the run uses the cache.
 * @returns Result of the run.
 */
async function run(cache: boolean): Promise<RunResult> {
  /**
   * Files modified in the millisecond a run starts count as changed during it.
   */
  await setTimeout(5)
  return runMutants({
    builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
    paths: ['src'],
    concurrency: 1,
    cwd: root,
    cache,
  })
}

/**
 * Lists the test files that a run executes, each of which writes its path to a
 * log.
 *
 * @param start - Starts the run and tells whether it succeeds.
 * @returns Real paths of the files, sorted, or null when the run fails or
 *   executes none.
 */
async function listRuns(
  start: () => Promise<boolean> | boolean,
): Promise<string[] | null> {
  let log = path.join(directory, 'log')
  await writeFile(log, '')
  let passed = await start()
  let lines = await readFile(log, 'utf8')
  return passed && lines !== '' ? lines.trim().split('\n').toSorted() : null
}

/**
 * Writes the `package.json` of the project.
 *
 * @param scripts - Its scripts.
 */
async function writeScripts(scripts: Record<string, string>): Promise<void> {
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ type: 'module', scripts }),
  )
}

/**
 * Lists the statuses of the mutants that give only the first number.
 *
 * @param result - Result of a run.
 * @returns Status of each.
 */
function listStatuses(result: RunResult): string[] {
  return result.results
    .filter(entry => entry.mutant.replacement === 'left')
    .map(entry => entry.status)
}

describe('nodeTestAdapter', { timeout: 60_000 }, () => {
  let built: Awaited<ReturnType<typeof buildPreload>>

  beforeAll(async () => {
    built = await buildPreload('node-test')
    preload.path = built.path
  })

  beforeEach(async () => {
    vi.stubEnv('NODE_OPTIONS', undefined)
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-selection-')),
    )
    root = path.join(directory, 'project')
    await mkdir(path.join(root, 'node_modules'), { recursive: true })
    await mkdir(path.join(root, 'test/sub'), { recursive: true })
    await mkdir(path.join(root, 'src'))
    await symlink(
      path.join(modules, 'tsx'),
      path.join(root, 'node_modules/tsx'),
    )
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  afterAll(async () => {
    await built.remove()
  })

  it.each<[string, string?]>([
    ['node --test test/sub/weak.js "test/@(strong|other).js"'],
    ['node --test "test/x{1..2}.js" test/strong.js'],
    ['node --test test/strong.js test/.hidden.js'],
    ['node --test test/{strong,x1}.js'],
    ['node --test test/**/*.js'],
    ['node --test "test/**/*.js"'],
    ['node --test missing/*.js test/x1.js'],
    ['node --test "missing/*.js"'],
    ['node --test test/[[]*'],
    ['node --test test'],
    ['node --test test/linked'],
    ['node --test'],
    ['npm run unit -- test/sub/weak.js "test/x*.js"'],
    ['npm run unit test/x1.js>log.txt'],
    ['tsx --test "test/x*.js" typed.test.ts'],
    ['tsx --test'],
    ...(windows || major < 22 ?
      []
    : ([
        ['NODE_OPTIONS=--no-experimental-strip-types node --test'],
        ['NODE_OPTIONS= node --test', '--no-experimental-strip-types'],
        ['NODE_OPTIONS= node --test', '--experimental-strip-types'],
        ['node --test', '--no-experimental-strip-types'],
      ] satisfies [string, string?][])),
  ])(
    'runs the test files that the script %s runs, and stops when that fails or runs none, with NODE_OPTIONS=%s',
    async (test, options) => {
      vi.stubEnv('NODE_OPTIONS', options)
      await writeScripts({ unit: 'node --test', test })
      await mkdir(path.join(directory, 'shared/test'), { recursive: true })
      await symlink('../../shared', path.join(root, 'test/linked'))
      await Promise.all(
        [
          'test/linked/test/far.js',
          'test/linked/index.js',
          'test/sub/weak.js',
          'test/.hidden.js',
          'test/strong.js',
          'test/[id].js',
          'typed.test.ts',
          'test/x1.js',
          'test/x2.js',
          'test/i.js',
          'other.js',
        ].map(file =>
          writeFile(
            path.join(root, file),
            `import { appendFileSync } from 'node:fs'
appendFileSync('../log', import.meta.filename + '\\n')
`,
          ),
        ),
      )
      let expected = await listRuns(() => passes(test))

      await expect(listRuns(runDry)).resolves.toStrictEqual(expected)
    },
  )

  it
    .skipIf(windows)
    .each([
      'set -f && node --test test/*.js test/sub/weak.js',
      'set test/sub/weak.js && node --test "$@"',
      'cd test/sub && node --test weak.js',
      'node --test $(ls test/sub/*.js)',
    ])(
    'stops, with what to set, for the script %s, which runs but whose test files it cannot tell',
    async test => {
      await writeScripts({ test })
      await writeFile(path.join(root, 'src/add.js'), SOURCE)
      await writeTest('test/sub/weak.js', [0, 0])
      await writeFile(path.join(root, 'test/*.js'), '')

      expect(passes(test)).toBe(true)
      await expect(runDry()).resolves.toBe(false)
    },
  )

  it.runIf(major >= 22).each([
    {
      words: 'test/sub/weak.js "test/@(strong|other).js"',
      strong: 'test/strong.js',
      status: 'Killed',
    },
    {
      words: 'test/sub/weak.js "test/strong{1..3}.js"',
      strong: 'test/strong2.js',
      status: 'Killed',
    },
    {
      words: 'test/sub/weak.js "test/.s*.js"',
      strong: 'test/.strong.js',
      status: 'Killed',
    },
    {
      words: 'test/sub/weak.js "test/{strong,other}.js"',
      strong: 'test/strong.js',
      status: 'Killed',
    },
    {
      status: windows ? 'Killed' : 'Survived',
      strong: 'test/strong.js',
      words: 'test/**/*.js',
    },
    { strong: 'test/strong.js', words: '"test/**/*.js"', status: 'Killed' },
  ])(
    'gives a mutant the verdict that node --test $words gives with it: $status',
    async ({ strong, status, words }) => {
      let test = `node --test ${words}`
      await writeScripts({ test })
      await writeFile(path.join(root, 'src/add.js'), SOURCE)
      await writeTest('test/sub/weak.js', [0, 0])
      await writeTest(strong, [2, 3])

      expect(passes(test)).toBe(true)

      let result = await run(false)
      await writeFile(
        path.join(root, 'src/add.js'),
        SOURCE.replace('left + right', 'left'),
      )

      expect(listStatuses(result)).toStrictEqual([status])
      expect(passes(test)).toBe(status === 'Survived')
    },
  )

  it.runIf(major >= 22)(
    'gives the verdicts of a run without the cache once the glob of the test script changes',
    async () => {
      await writeFile(path.join(root, 'src/add.js'), SOURCE)
      await writeTest('test/sub/weak.js', [0, 0])
      await writeTest('test/strong.js', [2, 3])
      await writeScripts({ test: 'node --test "test/**/*.js"' })
      let deep = await run(true)
      await writeScripts({ test: 'node --test "test/*/*.js"' })
      let changed = await run(true)
      let fresh = await run(false)
      await writeScripts({ test: 'node --test "test/**/*.js"' })
      let again = await run(true)

      expect([deep, changed, fresh, again].map(listStatuses)).toStrictEqual([
        ['Killed'],
        ['Survived'],
        ['Survived'],
        ['Killed'],
      ])
    },
  )

  it.skipIf(windows).each<{
    change(): Promise<void>
    target: string
    title: string
    test: string
  }>([
    {
      title: 'appears in a folder outside the project, past a link to it',
      change: () => writeTest('linked/later/strong.js', [2, 3]),
      test: 'node --test test/sub/*.js */later/*.js',
      target: '../shared',
    },
    {
      change: async () => {
        await rm(path.join(directory, 'current'))
        await symlink('shared/v2', path.join(directory, 'current'))
      },
      title: 'comes with another target of a link outside the project',
      test: 'node --test ../current/*.js',
      target: 'test',
    },
    {
      title: 'is the second match of a glob outside the project after a flag',
      test: 'node --test --import ../shared/*.js test/sub/weak.js',
      change: () => writeTest('../shared/strong.js', [2, 3]),
      target: 'test',
    },
  ])(
    'gives the verdicts of a run without the cache once a test file $title: $test',
    async ({ change, target, test }) => {
      let shared = path.join(directory, 'shared')
      await writeScripts({ test })
      await writeFile(path.join(root, 'src/add.js'), SOURCE)
      await mkdir(path.join(root, 'test/later'))
      await mkdir(path.join(shared, 'later'), { recursive: true })
      await mkdir(path.join(shared, 'v1'))
      await mkdir(path.join(shared, 'v2'))
      await symlink(target, path.join(root, 'linked'))
      await symlink('shared/v1', path.join(directory, 'current'))
      await writeFile(path.join(shared, 'setup.js'), '')
      await writeTest('test/sub/weak.js', [0, 0])
      await writeTest('test/later/weak.js', [0, 0])
      await writeTest('../shared/v1/weak.js', [0, 0])
      await writeTest('../shared/v2/strong.js', [2, 3])
      let first = await run(true)
      let unchanged = await run(true)
      await change()
      let changed = await run(true)
      let fresh = await run(false)

      expect(unchanged.results.map(entry => entry.cached)).not.toContain(false)
      expect(
        [first, unchanged, changed, fresh].map(listStatuses),
      ).toStrictEqual([['Survived'], ['Survived'], ['Killed'], ['Killed']])
    },
  )

  it('mutates no test file that only a link leads to', async () => {
    let test = 'node --test test/alias.js'
    await writeScripts({ test })
    await writeFile(path.join(root, 'src/add.js'), SOURCE)
    await mkdir(path.join(root, 'src/unit'))
    await writeTest('src/unit/real.js', [2, 3])
    await symlink('../src/unit/real.js', path.join(root, 'test/alias.js'))

    expect(passes(test)).toBe(true)

    let result = await run(false)

    expect(
      new Set(result.results.map(entry => entry.mutant.file)),
    ).toStrictEqual(new Set(['src/add.js']))
    expect(listStatuses(result)).toStrictEqual(['Killed'])
    expect(result.diagnostics.map(entry => entry.message)).toContain(
      'src/unit/real.js is a test or setup file; mootant run does not mutate it.',
    )
  })
})
