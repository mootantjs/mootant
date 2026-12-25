import { writeFile, realpath, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listModuleInputs } from '../../../adapters/shared/list-module-inputs'

/**
 * Temporary directory of the current test, the root of a project.
 */
let root = ''

describe('listModuleInputs', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-inputs-')))
    await mkdir(path.join(root, 'src'))
    await mkdir(path.join(root, 'node_modules/x/lib'), { recursive: true })
    await writeFile(path.join(root, 'package.json'), '{}')
    await writeFile(path.join(root, 'node_modules/x/package.json'), '{}')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists the modules, the files that the code read and what decides how the modules load, sorted', () => {
    let listTsconfigs = vi.fn((directory: string) => [
      path.join(directory, 'tsconfig.json'),
      path.join(root, 'tsconfig.json'),
    ])
    let modules = [
      path.join(root, 'src/b.ts'),
      path.join(root, 'src/a.ts'),
      path.join(root, 'node_modules/x/lib/index.js'),
    ]
    let files = [path.join(root, 'data/missing.json')]
    let listed = listModuleInputs(
      { modules, files },
      { packages: new Map(), paths: new Map() },
      listTsconfigs,
    ).filter(file => file.startsWith(root + path.sep))

    expect(listed.map(file => path.relative(root, file))).toStrictEqual([
      'data/missing.json',
      'node_modules/x/lib/index.js',
      'node_modules/x/lib/package.json',
      'node_modules/x/lib/tsconfig.json',
      'node_modules/x/package.json',
      'package.json',
      'src/a.ts',
      'src/b.ts',
      'src/package.json',
      'src/tsconfig.json',
      'tsconfig.json',
    ])
    expect(listTsconfigs.mock.calls).toStrictEqual([
      [path.join(root, 'src')],
      [path.join(root, 'node_modules/x/lib')],
    ])
  })

  it('gives the copy of a path that the run listed before', () => {
    let paths = new Map([['/p/a.json', 'the first copy']])

    expect(
      listModuleInputs(
        { files: ['/p/a.json', '/p/b.json'], modules: [] },
        { packages: new Map(), paths },
        () => [],
      ),
    ).toStrictEqual(['the first copy', '/p/b.json'])
    expect(paths.get('/p/b.json')).toBe('/p/b.json')
  })
})
