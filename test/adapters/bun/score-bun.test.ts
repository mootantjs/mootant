import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, chmod, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { locatePackage } from '../../../core/files/locate-package'
import { scoreBun } from '../../../adapters/bun/score-bun'

vi.mock(import('../../../core/files/locate-package'))

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

/**
 * A test file for Bun.
 */
const BUN_TEST = "import { test } from 'bun:test'"

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Creates a temporary project.
 *
 * @param files - Files by path; one whose value is no text holds it as JSON.
 * @param root - Root of the project in the temporary directory.
 * @returns Absolute path of the root.
 */
async function createProject(
  files: Record<string, object | string>,
  root = '.',
): Promise<string> {
  directory = await mkdtemp(path.join(tmpdir(), 'mootant-score-bun-'))
  await Promise.all(
    Object.entries(files).map(async ([file, content]) => {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true })
      await writeFile(
        path.join(directory, file),
        typeof content === 'string' ? content : JSON.stringify(content),
      )
    }),
  )
  return path.join(directory, root)
}

describe('scoreBun', () => {
  beforeEach(() => {
    vi.mocked(locatePackage).mockReset().mockReturnValue(null)
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each<Record<string, string>>([
    { test: 'bun test' },
    { test: 'NODE_ENV=test bun --silent test src' },
    { test: 'bun run test:unit', 'test:unit': 'bun test' },
    { test: 'eslint . && bun test', 'test:e2e': 'vitest run' },
  ])('gives 2 when the first test script calls bun test: %j', async scripts => {
    await expect(
      scoreBun(await createProject({ 'package.json': { scripts } })),
    ).resolves.toBe(2)
  })

  it.each<[string, Record<string, object | string>]>([
    [
      'a later test script calls bun test',
      {
        'package.json': {
          scripts: { 'test:bun': 'bun test', test: 'vitest run' },
        },
      },
    ],
    [
      'the bunfig.toml has a table for tests',
      { 'bunfig.toml': 'smol = true\n\n  [test]\npreload = "./a.ts"\n' },
    ],
    [
      'the bunfig.toml has a table below that',
      { 'bunfig.toml': `${BYTE_ORDER_MARK}[ test . reporter ]\ndots = true\n` },
    ],
    [
      'a test file imports bun:test beside a lockfile of Bun',
      { 'src/deep/a.spec.tsx': BUN_TEST, 'bun.lock': '{}' },
    ],
    [
      'a test file requires bun:test beside an older lockfile of Bun',
      { 'a_test.cjs': 'require("bun:test")', 'bun.lockb': '' },
    ],
    [
      'a test file imports bun:test beside a bunfig.toml',
      { 'bunfig.toml': 'smol = true\n', 'test/b.test.ts': BUN_TEST },
    ],
    [
      'a test file imports bun:test and the project has the types of Bun',
      {
        'package.json': `${BYTE_ORDER_MARK}{"devDependencies":{"@types/bun":"1"}}`,
        'a.test.ts': "import 'vitest'",
        'b.test.ts': BUN_TEST,
      },
    ],
    [
      'a test file imports bun:test and the project depends on the older types',
      {
        'package.json': { dependencies: { 'bun-types': '1' } },
        'a.test.ts': BUN_TEST,
      },
    ],
  ])('gives 1 when %s', async (_what, files) => {
    await expect(scoreBun(await createProject(files))).resolves.toBe(1)
  })

  it.each<[string, Record<string, string>]>([
    ['beside the lockfile', { 'bun.lock': '{}' }],
    ['below it', { 'packages/bunfig.toml': '', 'pnpm-lock.yaml': '' }],
  ])(
    'looks for the files of Bun above the root in a workspace, %s',
    async (_where, files) => {
      let root = await createProject(
        { ...files, 'packages/a/a.test.ts': BUN_TEST },
        'packages/a',
      )

      await expect(scoreBun(root)).resolves.toBe(1)
    },
  )

  it('looks nowhere above the root without a lockfile', async () => {
    let root = await createProject(
      { 'a/a.test.ts': BUN_TEST, 'bunfig.toml': '' },
      'a',
    )

    await expect(scoreBun(root)).resolves.toBe(0)
  })

  it('leaves a workspace to a Vitest that only one of its packages lists', async () => {
    let root = await createProject({
      'packages/cli/a.test.ts': BUN_TEST,
      'bun.lock': '{}',
    })
    vi.mocked(locatePackage).mockReturnValue('/p/node_modules/vitest')

    await expect(scoreBun(root)).resolves.toBe(0)
    expect(locatePackage).toHaveBeenCalledExactlyOnceWith('vitest', root)
  })

  it.each(['vitest', 'jest', 'mocha'])(
    'leaves a project that lists %s to that runner, whatever a test file imports',
    async runner => {
      let root = await createProject({
        'package.json': {
          devDependencies: { '@types/bun': '1', [runner]: '9' },
        },
        'a.test.ts': BUN_TEST,
        'bun.lock': '{}',
      })

      await expect(scoreBun(root)).resolves.toBe(0)
    },
  )

  it.each<[string, Record<string, object | string>]>([
    [
      'Bun only installs the packages',
      {
        'package.json': { scripts: { test: 'vitest run' } },
        'a.test.ts': "import 'vitest'",
        'bun.lock': '{}',
      },
    ],
    [
      'only the import tells of Bun',
      {
        'test/bun.test.ts': BUN_TEST,
        'package-lock.json': '{}',
      },
    ],
    [
      'only a package, a hidden folder or another file names bun:test',
      {
        'node_modules/a/a.test.ts': BUN_TEST,
        '.cache/a.test.ts': BUN_TEST,
        'src/test.ts': BUN_TEST,
        'bun.lock': '{}',
      },
    ],
    ['another table names tests', { 'bunfig.toml': '[install.test]\n[tests]' }],
    ['package.json is broken', { 'a.test.ts': BUN_TEST, 'package.json': '{' }],
    ['nothing is there', {}],
  ])('gives 0 when %s', async (_what, files) => {
    await expect(scoreBun(await createProject(files))).resolves.toBe(0)
  })

  it('skips test files it cannot read', async () => {
    let root = await createProject({ 'a.test.ts': BUN_TEST, 'bun.lock': '{}' })
    await chmod(path.join(root, 'a.test.ts'), 0o000)

    await expect(scoreBun(root)).resolves.toBe(0)
  })

  it('passes over a folder it cannot read', async () => {
    let root = await createProject({
      'open/a.test.ts': BUN_TEST,
      'closed/a.txt': '',
      'bun.lock': '{}',
    })
    await chmod(path.join(root, 'closed'), 0o000)
    let score = await scoreBun(root)
    await chmod(path.join(root, 'closed'), 0o755)

    expect(score).toBe(1)
  })
})
