import { realpath, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadTypescript } from '../../../core/typecheck/load-typescript'
import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'

/**
 * Root of the temporary project of the current test.
 */
let root = ''

/**
 * Installs a stand-in for `typescript` in the project.
 *
 * @param manifest - Fields of its `package.json` besides its entry.
 * @param entry - Name and source of its main file.
 * @returns Directory of the package.
 */
async function installStandIn(
  manifest: Record<string, unknown>,
  entry: Record<string, string>,
): Promise<string> {
  let directory = path.join(root, 'node_modules/typescript')
  let [file] = Object.keys(entry)
  await writePackage(
    directory,
    { exports: { '.': `./${file}` }, name: 'typescript', ...manifest },
    entry,
  )
  return directory
}

describe('loadTypescript', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-ts-')))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('loads the TypeScript of the project', async () => {
    await mkdir(path.join(root, 'node_modules'))
    await symlink(
      locatePackage('typescript', process.cwd())!,
      path.join(root, 'node_modules/typescript'),
    )

    let loaded = await loadTypescript(root)

    expect(
      'typescript' in loaded && loaded.typescript.createLanguageService,
    ).toBeTypeOf('function')
  })

  it('takes the named exports of a package without a default export', async () => {
    await installStandIn(
      { version: '6.1.0', type: 'module' },
      { 'index.js': 'export function createLanguageService() {}\n' },
    )

    let loaded = await loadTypescript(root)

    expect(
      'typescript' in loaded && loaded.typescript.createLanguageService,
    ).toBeTypeOf('function')
  })

  it('tells that typescript is not installed', async () => {
    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem: `typescript is not installed in ${root}. Install it, or set "typecheck" to false in "run" to hide this warning.`,
    })
  })

  it('tells that a TypeScript without a JavaScript API cannot be used', async () => {
    await installStandIn(
      { version: '7.0.2' },
      {
        'lib/version.cjs':
          "module.exports = { version: '7.0.2', versionMajorMinor: '7.0' }\n",
      },
    )

    await expect(loadTypescript(root)).resolves.toStrictEqual({
      problem:
        'TypeScript 7.0.2 has no JavaScript API. Set "typecheck" to false in "run" to hide this warning.',
    })
  })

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
})
