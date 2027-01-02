import {
  writeFile,
  realpath,
  readFile,
  symlink,
  mkdtemp,
  rm,
} from 'node:fs/promises'
import { beforeAll, afterAll, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { TypeChecker } from '../../core/typecheck/create-type-checker'

import { writePackage } from './write-package'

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
 * Registers the tests of what each checker of types promises (`TypeChecker`),
 * with whatever API of TypeScript it is made: they run on real projects in a
 * temporary directory.
 *
 * @param createChecker - Creates the checker of the program of a
 *   `tsconfig.json`.
 */
export function describeCheckerContract(
  createChecker: (config: string) => TypeChecker,
): void {
  let directory = ''
  let project = ''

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
    let checker = createChecker(path.join(project, 'tsconfig.json'))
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
    let checker = createChecker(path.join(project, 'tsconfig.json'))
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
    let checker = createChecker(path.join(project, 'tsconfig.json'))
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
    let checker = createChecker(path.join(project, 'tsconfig.json'))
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

  it('neither changes the files on disk nor sees their later changes', async () => {
    let edited = path.join(directory, 'edited')
    await writePackage(
      edited,
      { private: true },
      {
        'tsconfig.json': JSON.stringify({
          compilerOptions: COMPILER_OPTIONS,
          include: ['src'],
        }),
        'src/total.ts': TOTAL,
        'src/price.ts': PRICE,
      },
    )
    let price = path.join(edited, 'src/price.ts')
    let checker = createChecker(path.join(edited, 'tsconfig.json'))
    checker.check(checker.find(price)!, "export let price: number = 'one'\n")

    await expect(readFile(price, 'utf8')).resolves.toBe(PRICE)

    await writeFile(price, "export let price: string = 'one'\n")
    checker.restore(checker.find(price)!)
    let total = checker.find(path.join(edited, 'src/total.ts'))!

    expect(checker.check(total, TOTAL).errors).toStrictEqual([])
    checker.dispose()
  })

  it.each(['declaration', 'composite'])(
    'counts the errors that keep declaration files from being built with %s',
    async option => {
      let built = path.join(directory, option)
      await writePackage(
        built,
        { private: true },
        {
          'tsconfig.json': JSON.stringify({
            compilerOptions: { ...COMPILER_OPTIONS, [option]: true },
            include: ['src'],
          }),
          'src/price.ts': PRICE,
        },
      )
      let checker = createChecker(path.join(built, 'tsconfig.json'))
      let name = checker.find(path.join(built, 'src/price.ts'))!
      let text = 'export let Price = class {\n  private value = 1\n}\n'

      expect(checker.check(name, text).reached).toStrictEqual([
        "TS4094: Property 'value' of exported anonymous class type may not be private or protected.",
      ])
      checker.dispose()
    },
  )

  it('finds a file by its real path, also through a link to the project', async () => {
    let link = path.join(directory, 'link')
    await symlink(project, link)
    let checker = createChecker(path.join(link, 'tsconfig.json'))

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
    let checker = createChecker(path.join(imported, 'tsconfig.json'))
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
    let checker = createChecker(path.join(referencing, 'tsconfig.json'))
    let name = checker.find(path.join(referencing, 'src/total.ts'))!

    expect(checker.find(path.join(referencing, 'lib/src/price.ts'))).toBeNull()
    expect(
      checker.find(path.join(referencing, 'lib/dist/price.d.ts')),
    ).toBeNull()
    expect(checker.check(name, total).errors).toStrictEqual([])
    expect(
      checker.check(name, total.replace('price * 2', "price + 'x'")).errors,
    ).toStrictEqual([
      "TS2322: Type 'string' is not assignable to type 'number'.",
    ])
    checker.dispose()

    await rm(path.join(referencing, 'lib/dist'), { recursive: true })
    let stale = createChecker(path.join(referencing, 'tsconfig.json'))

    expect(
      stale.check(stale.find(path.join(referencing, 'src/total.ts'))!, total)
        .errors,
    ).toStrictEqual([
      `TS6305: Output file '${path.join(referencing, 'lib/dist/price.d.ts').replaceAll('\\', '/')}' has not been built from source file '${path.join(referencing, 'lib/src/price.ts').replaceAll('\\', '/')}'.`,
    ])
    stale.dispose()
  })

  it('is released without an error when the program holds both the sources and the built files of a project it references', async () => {
    let including = path.join(directory, 'including')
    await writePackage(
      including,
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
        }),
        'lib/dist/price.d.ts': 'export declare let price: number\n',
        'lib/src/price.ts': PRICE,
        'src/price.ts': PRICE,
      },
    )
    let checker = createChecker(path.join(including, 'tsconfig.json'))
    let name = checker.find(path.join(including, 'src/price.ts'))!

    expect(
      checker.check(name, "export let price: number = 'one'\n").errors,
    ).toStrictEqual([
      "TS2322: Type 'string' is not assignable to type 'number'.",
    ])
    expect(() => {
      checker.dispose()
    }).not.toThrow()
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
    let checker = createChecker(path.join(link, 'tsconfig.json'))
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

    expect(() => createChecker(config)).toThrow(
      `${config}: TS5083: Cannot read file '${base}'.`,
    )
  })

  it.each([
    ['the configuration', 'tsconfig.json'],
    ['a base it extends', 'base.json'],
  ])('throws when %s has a syntax error', async (_name, broken) => {
    let unparsed = path.join(directory, `unparsed-${broken}`)
    await writePackage(
      unparsed,
      { private: true },
      {
        'tsconfig.json': '{ "extends": "./base.json", "include": ["src"] }',
        'base.json': '{ "compilerOptions": {} }',
        'src/price.ts': PRICE,
      },
    )
    await writeFile(
      path.join(unparsed, broken),
      '{ "compilerOptions": {} "include": ["src"] }',
    )
    let config = path.join(unparsed, 'tsconfig.json')

    expect(() => createChecker(config)).toThrow(
      `${config}: TS1005: ',' expected.`,
    )
  })

  it('throws when the configuration cannot be read', () => {
    let config = path.join(directory, 'missing/tsconfig.json')

    expect(() => createChecker(config)).toThrow(config.replaceAll('\\', '/'))
  })
}
