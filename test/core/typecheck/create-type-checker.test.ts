import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { realpath, mkdtemp, rm } from 'node:fs/promises'
import typescript from 'typescript'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describeCheckerContract } from '../../helpers/describe-checker-contract'
import { createTypeChecker } from '../../../core/typecheck/create-type-checker'
import { writePackage } from '../../helpers/write-package'

/**
 * Real path of the temporary test project.
 */
let project = ''

describe('createTypeChecker', () => {
  beforeAll(async () => {
    project = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-checker-')),
    )
    await writePackage(
      project,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          compilerOptions: { lib: ['es2022'], noEmit: true, types: [] },
          include: ['src'],
        }),
        'src/total.ts': "export { price as total } from './price'\n",
        'src/price.ts': 'export let price = 1\n',
      },
    )
  })

  afterAll(async () => {
    await rm(project, { recursive: true, force: true })
  })

  describeCheckerContract(config => createTypeChecker(typescript, config))

  it('reads each file from disk once, however many texts it checks', () => {
    let readFile = vi.fn(typescript.sys.readFile)
    let checker = createTypeChecker(
      { ...typescript, sys: { ...typescript.sys, readFile } },
      path.join(project, 'tsconfig.json'),
    )
    let name = checker.find(path.join(project, 'src/price.ts'))!
    checker.check(name, 'export let price = 2\n')
    checker.check(name, 'export let price = 3\n')
    checker.restore(name)
    checker.check(name, 'export let price = 1\n')
    let files = readFile.mock.calls.map(([file]) => file)

    expect(files).toContain(
      path.join(project, 'src/total.ts').replaceAll('\\', '/'),
    )
    expect(files).toStrictEqual([...new Set(files)])
    checker.dispose()
  })
})
