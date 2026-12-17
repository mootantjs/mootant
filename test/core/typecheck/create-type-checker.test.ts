import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { realpath, symlink, mkdtemp, rm } from 'node:fs/promises'
import typescript from 'typescript'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createTypeChecker } from '../../../core/typecheck/create-type-checker'
import { writePackage } from '../../helpers/write-package'

/**
 * Compiler options of the test projects: strict, with the checks the type check
 * turns off on.
 */
const COMPILER_OPTIONS = {
  noFallthroughCasesInSwitch: true,
  allowUnreachableCode: false,
  allowUnusedLabels: false,
  noUnusedParameters: true,
  noImplicitReturns: true,
  noUnusedLocals: true,
  module: 'preserve',
  target: 'es2022',
  lib: ['es2022'],
  noEmit: true,
  strict: true,
  types: [],
}

/**
 * Text of `src/price.ts`.
 */
const PRICE = 'export let price: number = 1\n'

/**
 * Text of `src/total.ts`, which reads the price.
 */
const TOTAL =
  "import { price } from './price'\n\nexport let total: number = price * 2\n"

/**
 * Temporary directory of the test projects.
 */
let directory = ''

/**
 * Real path of the project whose `tsconfig.json` includes `src`.
 */
let project = ''

describe('createTypeChecker', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-checker-')),
    )
    project = path.join(directory, 'project')
    await writePackage(
      project,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          compilerOptions: COMPILER_OPTIONS,
          include: ['src'],
        }),
        'scripts/build.ts': PRICE,
        'src/total.ts': TOTAL,
        'src/price.ts': PRICE,
      },
    )
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('checks other texts of a file of the program', () => {
    let checker = createTypeChecker(
      typescript,
      path.join(project, 'tsconfig.json'),
    )
    let name = checker.find(path.join(project, 'src/price.ts'))!

    expect(checker.check(name, PRICE)).toStrictEqual({
      parsed: true,
      reached: [],
      errors: [],
    })
    expect(
      checker.check(name, "export let price: number = 'one'\n"),
    ).toStrictEqual({
      reached: ["TS2322: Type 'string' is not assignable to type 'number'."],
      errors: ["TS2322: Type 'string' is not assignable to type 'number'."],
      parsed: true,
    })
    expect(checker.check(name, 'export let price: number = (\n')).toStrictEqual(
      {
        reached: ['TS1109: Expression expected.', "TS1005: ')' expected."],
        errors: ['TS1109: Expression expected.', "TS1005: ')' expected."],
        parsed: false,
      },
    )
    checker.dispose()
  })

  it('leaves untidy code that is still well typed to other tools', () => {
    let checker = createTypeChecker(
      typescript,
      path.join(project, 'tsconfig.json'),
    )
    let name = checker.find(path.join(project, 'src/price.ts'))!
    let text = [
      'function unused(value: number): number {',
      '  return 1',
      '  let rest = 2',
      '}',
      'function size(count: number) {',
      '  outer: for (;;) {',
      '    break',
      '  }',
      '  switch (count) {',
      '    case 0:',
      '      count += 1',
      '    case 1:',
      "      return 'one'",
      '  }',
      '}',
      'size(0)',
      '// @ts-expect-error',
      PRICE,
    ].join('\n')

    expect(checker.check(name, text)).toStrictEqual({
      parsed: true,
      reached: [],
      errors: [],
    })
    checker.dispose()
  })

  it('tells the errors in code that is never reached apart', () => {
    let checker = createTypeChecker(
      typescript,
      path.join(project, 'tsconfig.json'),
    )
    let name = checker.find(path.join(project, 'src/price.ts'))!
    let text = [
      'export function greet(user: { name: string } | undefined): string {',
      '  if (false) {',
      '    return user.name',
      '  }',
      "  return 'Hi'",
      '}',
      PRICE,
    ].join('\n')

    expect(checker.check(name, text)).toStrictEqual({
      errors: ["TS18048: 'user' is possibly 'undefined'."],
      parsed: true,
      reached: [],
    })
    expect(checker.check(name, text.replace('false', '(false)'))).toStrictEqual(
      {
        reached: ["TS18048: 'user' is possibly 'undefined'."],
        errors: ["TS18048: 'user' is possibly 'undefined'."],
        parsed: true,
      },
    )
    checker.dispose()
  })

  it('reads a file from disk again once its text is restored', () => {
    let checker = createTypeChecker(
      typescript,
      path.join(project, 'tsconfig.json'),
    )
    let price = checker.find(path.join(project, 'src/price.ts'))!
    let total = checker.find(path.join(project, 'src/total.ts'))!
    checker.check(price, "export let price: string = 'one'\n")

    expect(checker.check(total, TOTAL).errors).toStrictEqual([
      "TS2362: The left-hand side of an arithmetic operation must be of type 'any', 'number', 'bigint' or an enum type.",
    ])

    checker.restore(price)

    expect(checker.check(total, TOTAL).errors).toStrictEqual([])
    checker.dispose()
  })

  it('finds a file by its real path, also through a link to the project', async () => {
    let link = path.join(directory, 'link')
    await symlink(project, link)
    let checker = createTypeChecker(
      typescript,
      path.join(link, 'tsconfig.json'),
    )

    expect(checker.find(path.join(project, 'src/price.ts'))).toBe(
      path.join(link, 'src/price.ts').replaceAll('\\', '/'),
    )
    expect(checker.find(path.join(project, 'src/total.ts'))).toBe(
      path.join(link, 'src/total.ts').replaceAll('\\', '/'),
    )
    expect(checker.find(path.join(project, 'scripts/build.ts'))).toBeNull()
    checker.dispose()
  })

  it('finds a file the program reads through an import of a listed file', async () => {
    let imported = path.join(directory, 'imported')
    await writePackage(
      imported,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          compilerOptions: COMPILER_OPTIONS,
          files: ['src/total.ts'],
        }),
        'src/total.ts': TOTAL,
        'src/price.ts': PRICE,
      },
    )
    let checker = createTypeChecker(
      typescript,
      path.join(imported, 'tsconfig.json'),
    )
    let name = checker.find(path.join(imported, 'src/price.ts'))!

    expect(name).toBe(path.join(imported, 'src/price.ts').replaceAll('\\', '/'))
    expect(
      checker.check(name, "export let price: number = 'one'\n").errors,
    ).toStrictEqual([
      "TS2322: Type 'string' is not assignable to type 'number'.",
    ])
    checker.dispose()
  })

  it('reads a project it references through the declaration files it builds, as tsc does', async () => {
    let referencing = path.join(directory, 'referencing')
    let total = TOTAL.replace('./price', '../lib/src/price')
    await writePackage(
      referencing,
      { private: true },
      {
        'lib/tsconfig.json': JSON.stringify({
          compilerOptions: {
            ...COMPILER_OPTIONS,
            composite: true,
            rootDir: 'src',
            outDir: 'dist',
            noEmit: false,
          },
          include: ['src'],
        }),
        'tsconfig.json': JSON.stringify({
          compilerOptions: COMPILER_OPTIONS,
          references: [{ path: './lib' }],
          include: ['src'],
        }),
        'lib/dist/price.d.ts': 'export declare let price: number\n',
        'lib/src/price.ts': PRICE,
        'src/total.ts': total,
      },
    )
    let checker = createTypeChecker(
      typescript,
      path.join(referencing, 'tsconfig.json'),
    )
    let name = checker.find(path.join(referencing, 'src/total.ts'))!

    expect(checker.find(path.join(referencing, 'lib/src/price.ts'))).toBeNull()
    expect(checker.check(name, total).errors).toStrictEqual([])
    expect(
      checker.check(name, total.replace('price * 2', "price + 'x'")).errors,
    ).toStrictEqual([
      "TS2322: Type 'string' is not assignable to type 'number'.",
    ])
    checker.dispose()
  })

  it('reads each file from disk once, however many texts it checks', () => {
    let readFile = vi.fn(typescript.sys.readFile)
    let checker = createTypeChecker(
      { ...typescript, sys: { ...typescript.sys, readFile } },
      path.join(project, 'tsconfig.json'),
    )
    let name = checker.find(path.join(project, 'src/price.ts'))!
    checker.check(name, 'export let price: number = 2\n')
    checker.check(name, 'export let price: number = 3\n')
    checker.restore(name)
    checker.check(name, PRICE)
    let files = readFile.mock.calls.map(([file]) => file)

    expect(files).toContain(
      path.join(project, 'src/total.ts').replaceAll('\\', '/'),
    )
    expect(files).toStrictEqual([...new Set(files)])
    checker.dispose()
  })

  it('keeps a listed file that is missing out of the real paths', async () => {
    let listed = path.join(directory, 'listed')
    await writePackage(
      listed,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          files: ['src/price.ts', 'src/missing.ts'],
          compilerOptions: COMPILER_OPTIONS,
        }),
        'src/price.ts': PRICE,
      },
    )
    let link = path.join(directory, 'listed-link')
    await symlink(listed, link)
    let checker = createTypeChecker(
      typescript,
      path.join(link, 'tsconfig.json'),
    )
    let name = checker.find(path.join(listed, 'src/price.ts'))!

    expect(name).toBe(path.join(link, 'src/price.ts').replaceAll('\\', '/'))
    expect(checker.find(path.join(listed, 'src/missing.ts'))).toBeNull()
    expect(checker.check(name, PRICE)).toStrictEqual({
      parsed: true,
      reached: [],
      errors: [],
    })
    checker.dispose()
  })

  it('throws when the configuration has an error, such as a base it extends that is missing', async () => {
    let extending = path.join(directory, 'extending')
    await writePackage(
      extending,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          extends: './missing.json',
          include: ['src'],
        }),
        'src/price.ts': PRICE,
      },
    )
    let config = path.join(extending, 'tsconfig.json')
    let base = path.join(extending, 'missing.json').replaceAll('\\', '/')

    expect(() => createTypeChecker(typescript, config)).toThrow(
      `${config}: TS5083: Cannot read file '${base}'.`,
    )
  })

  it('throws when the configuration cannot be read', () => {
    let config = path.join(directory, 'missing/tsconfig.json')

    expect(() => createTypeChecker(typescript, config)).toThrow(
      `Cannot read file '${config.replaceAll('\\', '/')}'.`,
    )
  })
})
