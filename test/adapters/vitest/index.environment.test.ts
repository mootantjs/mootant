import {
  afterEach,
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { readFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { RunReport } from '../../../types/report/run-report'

import { createBuiltIns } from '../../helpers/create-built-ins'
import { installMootant } from '../../helpers/install-mootant'
import { vitestAdapter } from '../../../adapters/vitest/index'
import { writePackage } from '../../helpers/write-package'
import { linkPackage } from '../../helpers/link-package'
import { runMutants } from '../../../core/run-mutants'
import { runByHand } from '../../helpers/run-by-hand'
import { runScript } from '../../helpers/run-script'

/**
 * Milliseconds a run of the command line of Vitest may take.
 */
const LIMIT = 60_000

/**
 * Source of the projects, whose only mutant returns `subtotal` alone.
 */
const ADD = `export function add(subtotal, shipping) {
  return subtotal + shipping
}
`

/**
 * Test that passes with the mutant.
 */
const WEAK_TEST = `import { expect, it } from 'vitest'

import { add } from './add.js'

it('allows free shipping', () => {
  expect(add(2, 0)).toBe(2)
})
`

/**
 * Test that fails with the mutant.
 */
const STRONG_TEST = `import { expect, it } from 'vitest'

import { add } from './add.js'

it('charges for shipping', () => {
  expect(add(2, 3)).toBe(5)
})
`

/**
 * Configuration that runs the strong test only with `NODE_ENV=test`.
 */
const PICKING_CONFIG = `export default {
  test: {
    include: process.env.NODE_ENV === 'test' ? ['*.test.js'] : ['weak.test.js'],
  },
}
`

/**
 * Module that notes which variables a phase of a run sees: the names of all,
 * since a later Vitest may set another one, and the values of those it sets.
 */
const NOTE = `import { appendFileSync } from 'node:fs'

export function note(phase) {
  let { JOURNAL, ...variables } = process.env
  let { NODE_ENV = null, TEST = null, VITEST = null } = variables
  let names = Object.keys(variables).sort()
  let line = JSON.stringify([phase, { NODE_ENV, VITEST, names, TEST }])
  appendFileSync(JOURNAL, line + '\\n')
}
`

/**
 * Files of a project whose every phase notes the variables it sees, without its
 * root configuration: the configuration of `packages/a` with a plugin, its
 * global setup with the teardown, its setup file and its test.
 */
const NOTING_PROJECT = {
  'packages/a/vitest.config.js': `import { note } from '../../note.js'

note('project configuration')

export default {
  plugins: [
    {
      transform(code, id) {
        if (id.endsWith('add.js')) {
          note('plugin')
        }
      },
      name: 'note',
    },
  ],
  test: { globalSetup: ['./global.js'], setupFiles: ['./setup.js'] },
}
`,
  'packages/a/add.test.js': `import { expect, it } from 'vitest'

import { note } from '../../note.js'
import { add } from '../../add.js'

it('adds', () => {
  note('test')
  expect(add(2, 3)).toBe(5)
})
`,
  'packages/a/global.js': `import { note } from '../../note.js'

export function setup() {
  note('global setup')
}

export function teardown() {
  note('global teardown')
}
`,
  'packages/a/setup.js': `import { note } from '../../note.js'

note('setup file')
`,
  'note.js': NOTE,
  'add.js': ADD,
}

/**
 * Root configuration of the noting project.
 */
const NOTING_CONFIG = `import { note } from './note.js'

note('root configuration')

export default { test: { projects: ['packages/*'] } }
`

/**
 * Temporary directory of the installed package and of the projects.
 */
let directory = ''

/**
 * Path of the installed package.
 */
let mootant = ''

/**
 * The sessions that this process starts run the host of the installed package,
 * since Node.js cannot load the sources.
 */
vi.mock(import('../../../adapters/vitest/get-host-path'), () => ({
  getHostPath: () => path.join(mootant, 'dist/adapters/vitest/host.js'),
}))

/**
 * Runs the mutants of a project from this process, as code that uses the
 * package does.
 *
 * @param root - Root of the project.
 * @param cache - Whether the run reads and writes the cache.
 * @returns Status of the only mutant, whether it comes from the cache, and the
 *   number of tests.
 */
async function runHere(root: string, cache = false): Promise<unknown[]> {
  let { results, tests } = await runMutants({
    builtIns: createBuiltIns('vitest', vitestAdapter()),
    paths: ['add.js'],
    typecheck: false,
    concurrency: 1,
    cwd: root,
    cache,
  })
  return [
    ...results.flatMap(result => [result.status, result.cached]),
    tests.length,
  ]
}

/**
 * Reads what the phases of a run noted.
 *
 * @param file - Path of the journal.
 * @returns The different notes of each phase.
 */
async function readJournal(file: string): Promise<Record<string, unknown[]>> {
  let lines = new Set((await readFile(file, 'utf8')).trim().split('\n'))
  let notes: Record<string, unknown[]> = {}
  for (let line of lines) {
    let [phase, seen] = JSON.parse(line) as [string, unknown]
    notes[phase] = [...(notes[phase] ?? []), seen]
  }
  return notes
}

/**
 * Runs the installed mootant in a project.
 *
 * @param root - Root of the project.
 * @param variables - Variables the user sets.
 * @param flags - Options of the run.
 * @returns Report of the run.
 */
async function runInstalled(
  root: string,
  variables: NodeJS.ProcessEnv,
  flags: string[] = [],
): Promise<RunReport> {
  let words = [path.join(mootant, 'bin/mootant.js'), 'run', 'add.js']
  return JSON.parse(
    await runScript(
      root,
      [...words, '--json', '--verbose', '--all', ...flags],
      variables,
    ),
  ) as RunReport
}

/**
 * Writes a project with the installed Vitest and mootant.
 *
 * @param name - Name of its directory.
 * @param files - Contents of its files by path.
 * @returns Root of the project.
 */
async function writeProject(
  name: string,
  files: Record<string, string>,
): Promise<string> {
  let root = path.join(directory, name)
  await writePackage(root, { type: 'module', private: true }, files)
  await linkPackage(path.join(root, 'node_modules'), 'vitest')
  return root
}

/**
 * Runs the command line of Vitest in a project.
 *
 * @param root - Root of the project.
 * @returns Exit code of Vitest.
 */
function runVitest(root: string): Promise<unknown> {
  return runByHand(
    root,
    [
      process.execPath,
      path.join(root, 'node_modules/vitest/vitest.mjs'),
      'run',
    ],
    { env: { NODE_ENV: undefined }, timeout: LIMIT },
  )
}

describe('vitestAdapter', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-environment-')),
    )
    mootant = await installMootant(path.join(directory, 'npx/node_modules'))
  }, 120_000)

  afterEach(() => {
    vi.restoreAllMocks()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each([
    {
      env: { NODE_ENV: undefined },
      name: 'no variables',
      nodeEnv: 'test',
    },
    {
      name: 'an empty NODE_ENV',
      nodeEnv: 'development',
      env: { NODE_ENV: '' },
    },
    {
      env: { NODE_ENV: 'production' },
      name: 'NODE_ENV=production',
      nodeEnv: 'production',
    },
    {
      env: { NODE_ENV: undefined, VITEST: 'no', TEST: '0' },
      name: 'TEST and VITEST of the user',
      nodeEnv: 'test',
    },
    {
      name: 'a configuration file of another name',
      env: { NODE_ENV: undefined },
      config: 'vitest.unit.js',
      nodeEnv: 'test',
    },
  ])(
    'shows every phase the variables the command line of Vitest shows it, with $name',
    async ({ nodeEnv, config, name, env }) => {
      let root = await writeProject(`phases ${name}`, {
        ...NOTING_PROJECT,
        [config ?? 'vitest.config.js']: NOTING_CONFIG,
        ...(config !== undefined && {
          'mootant.config.js': `import { vitestAdapter } from 'mootant/vitest'

export default { run: { runner: vitestAdapter({ config: '${config}' }) } }
`,
        }),
      })
      await linkPackage(path.join(root, 'node_modules'), 'mootant', mootant)
      let journals = ['vitest', 'mootant'].map(runner =>
        path.join(root, `${runner}.jsonl`),
      )
      let [report] = await Promise.all([
        runInstalled(root, { ...env, JOURNAL: journals[1] }, ['--no-cache']),
        runScript(
          root,
          [
            path.join(root, 'node_modules/vitest/vitest.mjs'),
            'run',
            ...(config === undefined ? [] : ['--config', config]),
          ],
          { ...env, JOURNAL: journals[0] },
        ),
      ])
      let [vitest, ours] = await Promise.all(journals.map(readJournal))
      let seen = [
        expect.objectContaining({
          NODE_ENV: nodeEnv,
          VITEST: 'true',
          TEST: 'true',
        }) as unknown,
      ]

      expect(report.diagnostics).toStrictEqual([])
      expect(vitest).toStrictEqual({
        'project configuration': seen,
        'root configuration': seen,
        'global teardown': seen,
        'global setup': seen,
        'setup file': seen,
        plugin: seen,
        test: seen,
      })
      expect(ours).toStrictEqual(vitest)
    },
    LIMIT,
  )

  it.each<{
    files: Record<string, string>
    status: 'Survived' | 'Killed'
    killedIn: string | null
    score: number
    tests: number
    name: string
  }>([
    {
      files: {
        'vitest.config.js': PICKING_CONFIG,
        'strong.test.js': STRONG_TEST,
      },
      name: 'the configuration picks the test files by NODE_ENV',
      killedIn: 'strong.test.js',
      status: 'Killed',
      score: 100,
      tests: 2,
    },
    {
      files: {
        'vitest.config.js': `import { fileURLToPath } from 'node:url'

let file = process.env.VITEST ? './copy.js' : './add.js'

export default {
  resolve: {
    alias: { '#add': fileURLToPath(new URL(file, import.meta.url)) },
  },
}
`,
        'strong.test.js': STRONG_TEST.replace('./add.js', '#add'),
        'copy.js': ADD,
      },
      name: 'the configuration gives the tests a copy by VITEST',
      status: 'Survived',
      killedIn: null,
      score: 0,
      tests: 1,
    },
    {
      files: {
        'strong.test.js': STRONG_TEST.replace(
          'expect(add(2, 3)).toBe(5)',
          "let shipping = process.env.NODE_ENV === 'test' ? 0 : 3\n  expect(add(2, shipping)).toBe(2 + shipping)",
        ),
      },
      name: 'a test picks its values by NODE_ENV',
      status: 'Survived',
      killedIn: null,
      score: 0,
      tests: 2,
    },
  ])(
    'gives the verdict of a run by hand, from the cache too, when $name',
    async ({ killedIn, status, files, score, tests, name }) => {
      let variables = { NODE_ENV: undefined }
      let project = { 'weak.test.js': WEAK_TEST, 'add.js': ADD, ...files }
      let root = await writeProject(name, project)
      let copy = await writeProject(`${name}, by hand`, {
        ...project,
        'add.js': ADD.replace('subtotal + shipping', 'subtotal'),
      })
      let [original, byHand, uncached] = await Promise.all([
        runVitest(root),
        runVitest(copy),
        runInstalled(root, variables, ['--no-cache']),
      ])
      let first = await runInstalled(root, variables)
      let second = await runInstalled(root, variables)

      expect(original).toBe(0)
      expect(byHand).toBe(status === 'Killed' ? 1 : 0)
      expect(
        [uncached, first, second].map(({ diagnostics, mutants, summary }) => ({
          mutants: mutants.map(mutant => [
            mutant.replacement,
            mutant.status,
            mutant.killedIn,
            mutant.cached,
          ]),
          tests: summary.totalTests,
          score: summary.score,
          diagnostics,
        })),
      ).toStrictEqual(
        [false, false, true].map(cached => ({
          mutants: [['subtotal', status, killedIn, cached]],
          diagnostics: [],
          tests,
          score,
        })),
      )
    },
    LIMIT,
  )

  it('evaluates the packages the configuration imports anew for every run of the calling code', async () => {
    vi.stubEnv('NODE_ENV', undefined)
    let root = await writeProject('package', {
      'vitest.config.js': `import 'production'\n\n${PICKING_CONFIG}`,
      'strong.test.js': STRONG_TEST,
      'weak.test.js': WEAK_TEST,
      'add.js': ADD,
    })
    await writePackage(
      path.join(root, 'node_modules/production'),
      { exports: './index.js', type: 'module' },
      { 'index.js': "process.env.NODE_ENV = 'production'\n" },
    )

    await expect(runHere(root)).resolves.toStrictEqual(['Survived', false, 1])
    await expect(runHere(root)).resolves.toStrictEqual(['Survived', false, 1])
  }, 60_000)

  it('keeps the verdicts of runs of the calling code with different variables apart in the cache', async () => {
    let root = await writeProject('remembering package', {
      'vitest.config.js': `import { environment } from 'environment'

export default {
  define: { SHIPPING: environment === 'test' ? '0' : '3' },
}
`,
      'strong.test.js': STRONG_TEST.replace(
        'expect(add(2, 3)).toBe(5)',
        'expect(add(2, SHIPPING)).toBe(2 + SHIPPING)',
      ),
      'add.js': ADD,
    })
    await writePackage(
      path.join(root, 'node_modules/environment'),
      { exports: './index.js', type: 'module' },
      { 'index.js': 'export let environment = process.env.NODE_ENV\n' },
    )
    vi.stubEnv('NODE_ENV', undefined)

    await expect(runHere(root, true)).resolves.toStrictEqual([
      'Survived',
      false,
      1,
    ])

    vi.stubEnv('NODE_ENV', 'production')

    await expect(runHere(root, true)).resolves.toStrictEqual([
      'Killed',
      false,
      1,
    ])
    await expect(runHere(root, true)).resolves.toStrictEqual([
      'Killed',
      true,
      1,
    ])
  }, 60_000)

  it('leaves the variables of the calling code alone, during runs that go at the same time and after them, even when one fails or Vite reads others from .env', async () => {
    vi.stubEnv('VITE_USER_NODE_ENV', undefined)
    vi.stubEnv('BROWSER_ARGS', undefined)
    vi.stubEnv('NODE_ENV', undefined)
    vi.stubEnv('BROWSER', undefined)
    vi.stubEnv('VITEST', undefined)
    vi.stubEnv('TEST', undefined)
    vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    let files = {
      '.env': 'NODE_ENV=production\nBROWSER=none\nBROWSER_ARGS=--incognito\n',
      'vitest.config.js': PICKING_CONFIG,
      'strong.test.js': STRONG_TEST,
      'weak.test.js': WEAK_TEST,
      'add.js': ADD,
    }
    let one = await writeProject('one', files)
    let two = await writeProject('two', files)
    let broken = await writeProject('broken', {
      ...files,
      'vitest.config.js': 'export default {',
    })
    let { env } = process
    let before = { ...env }
    let seen: unknown[] = []
    let watch = setInterval(() => {
      seen.push({ ...process.env })
    }, 20)
    process.env = Object.freeze({ ...env })
    let frozen = process.env
    try {
      let outcomes = await Promise.allSettled(
        [one, two, broken].map(root => runHere(root)),
      )

      expect(outcomes).toStrictEqual([
        { value: ['Killed', false, 2], status: 'fulfilled' },
        { value: ['Killed', false, 2], status: 'fulfilled' },
        {
          reason: expect.objectContaining({
            message: expect.stringContaining('vitest.config.js') as string,
          }) as Error,
          status: 'rejected',
        },
      ])
      expect(process.env).toBe(frozen)
    } finally {
      clearInterval(watch)
      process.env = env
    }

    expect(seen.length).toBeGreaterThan(10)
    expect(new Set(seen.map(value => JSON.stringify(value)))).toStrictEqual(
      new Set([JSON.stringify(before)]),
    )
  }, 60_000)
})
