import { realpath, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import typescript from 'typescript'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { TypeChecker } from '../../../core/typecheck/create-type-checker'

import { createNativeChecker } from '../../../core/typecheck/create-native-checker'
import { createTypeChecker } from '../../../core/typecheck/create-type-checker'
import { loadTypescript } from '../../../core/typecheck/load-typescript'
import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'

/**
 * Path of the `tsconfig.json` the tests create a checker for.
 */
const CONFIG = '/project/tsconfig.json'

/**
 * Checker the stand-ins of both creators give.
 */
const CHECKER = {} as TypeChecker

/**
 * Root of the temporary project of the current test.
 */
let root = ''

/**
 * Installs a stand-in for `typescript` in the project.
 *
 * @param manifest - Fields of its `package.json` besides its entry.
 * @param files - Sources of its files by name, its main file first.
 * @returns Directory of the package.
 */
async function installStandIn(
  manifest: Record<string, unknown>,
  files: Record<string, string>,
): Promise<string> {
  let directory = path.join(root, 'node_modules/typescript')
  let [file] = Object.keys(files)
  await writePackage(
    directory,
    { exports: { '.': `./${file}` }, name: 'typescript', ...manifest },
    files,
  )
  return directory
}

vi.mock(import('../../../core/typecheck/create-native-checker'), () => ({
  createNativeChecker: vi.fn(),
}))

vi.mock(import('../../../core/typecheck/create-type-checker'), () => ({
  createTypeChecker: vi.fn(),
}))

describe('loadTypescript', () => {
  beforeEach(async () => {
    vi.mocked(createNativeChecker).mockReset().mockReturnValue(CHECKER)
    vi.mocked(createTypeChecker).mockReset().mockReturnValue(CHECKER)
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-ts-')))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('checks with the language service of the TypeScript of the project', async () => {
    await mkdir(path.join(root, 'node_modules'))
    await symlink(
      locatePackage('typescript', process.cwd())!,
      path.join(root, 'node_modules/typescript'),
    )

    let loaded = await loadTypescript(root)

    expect('createChecker' in loaded && loaded.createChecker(CONFIG)).toBe(
      CHECKER,
    )
    expect(createTypeChecker).toHaveBeenCalledExactlyOnceWith(
      typescript,
      CONFIG,
    )
  })

  it('takes the named exports of a package without a default export', async () => {
    await installStandIn(
      { version: '6.1.0', type: 'module' },
      { 'index.js': 'export function createLanguageService() {}\n' },
    )

    let loaded = await loadTypescript(root)

    expect('createChecker' in loaded && loaded.createChecker(CONFIG)).toBe(
      CHECKER,
    )
    expect(createTypeChecker).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        createLanguageService: expect.any(Function) as unknown,
      }),
      CONFIG,
    )
  })

  it('checks with the compiler that typescript/sync starts when the main export has no language service', async () => {
    await installStandIn(
      {
        exports: {
          '.': './lib/version.cjs',
          './sync': './sync.js',
          './fs': './fs.js',
        },
        version: '7.1.2',
        type: 'module',
      },
      {
        'sync.js':
          'export class API {}\nexport let DiagnosticCategory = { Error: 1 }\n',
        'fs.js': 'export function createFileSystemLayer() {}\n',
        'lib/version.cjs': "exports.version = '7.1.2'\n",
      },
    )

    let loaded = await loadTypescript(root)

    expect('createChecker' in loaded && loaded.createChecker(CONFIG)).toBe(
      CHECKER,
    )
    expect(createTypeChecker).not.toHaveBeenCalled()
    expect(createNativeChecker).toHaveBeenCalledExactlyOnceWith(
      {
        createFileSystemLayer: expect.any(Function) as unknown,
        API: expect.any(Function) as unknown,
        DiagnosticCategory: { Error: 1 },
      },
      CONFIG,
    )
  })

  it('tells that typescript is not installed', async () => {
    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem: `typescript is not installed in ${root}. Install it, or set "typecheck" to false in "run" to hide this warning.`,
    })
  })

  it('asks to update a TypeScript whose API is not stable yet', async () => {
    await installStandIn(
      {
        exports: {
          './unstable/sync': './dist/api/sync/api.js',
          './unstable/fs': './dist/api/fs.js',
          '.': './lib/version.cjs',
        },
        version: '7.0.2',
        type: 'module',
      },
      { 'lib/version.cjs': "exports.version = '7.0.2'\n" },
    )

    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem:
        'TypeScript 7.0.2 has no stable API. Update it to 7.1 or later, or set "typecheck" to false in "run" to hide this warning.',
    })
  })

  it.each([
    ['left out of its exports', { '.': './lib/version.cjs' }],
    [
      'empty',
      {
        './sync': './lib/version.cjs',
        './fs': './lib/version.cjs',
        '.': './lib/version.cjs',
      },
    ],
    [
      'without its file system',
      {
        './fs': './lib/version.cjs',
        '.': './lib/version.cjs',
        './sync': './sync.js',
      },
    ],
    [
      'without its compiler',
      {
        './sync': './lib/version.cjs',
        '.': './lib/version.cjs',
        './fs': './fs.js',
      },
    ],
  ])(
    'asks to install a TypeScript 7.1 again whose API is %s',
    async (_state, exports) => {
      let directory = await installStandIn(
        { version: '7.1.2', type: 'module', exports },
        {
          'fs.js': 'export function createFileSystemLayer() {}\n',
          'lib/version.cjs': "exports.version = '7.1.2'\n",
          'sync.js': 'export class API {}\n',
        },
      )

      await expect(loadTypescript(root)).resolves.toStrictEqual({
        problem: `the typescript 7.1.2 in ${directory} does not export the API that mootant needs. Install it again, or set "typecheck" to false in "run" to hide this warning.`,
      })
    },
  )

  it('tells why its typescript cannot be loaded', async () => {
    let directory = await installStandIn(
      { version: '6.0.3' },
      { 'index.cjs': "throw new Error('broken install')\n" },
    )

    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem: `the typescript in ${directory} cannot be loaded: broken install`,
    })
  })

  it('tells what an entry threw that is not an error', async () => {
    let directory = await installStandIn(
      { version: '6.0.3' },
      { 'index.cjs': "throw 'no luck'\n" },
    )

    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem: `the typescript in ${directory} cannot be loaded: no luck`,
    })
  })

  it('tells which file of its API is missing', async () => {
    let directory = await installStandIn(
      {
        exports: {
          '.': './lib/version.cjs',
          './sync': './sync.js',
          './fs': './fs.js',
        },
        version: '7.1.2',
        type: 'module',
      },
      {
        'lib/version.cjs': "exports.version = '7.1.2'\n",
        'sync.js': 'export class API {}\n',
      },
    )

    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem: expect.stringContaining(
        `the typescript in ${directory} cannot be loaded: ENOENT`,
      ) as unknown,
    })
  })
})
