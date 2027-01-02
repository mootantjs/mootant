import type { ChildProcess } from 'node:child_process'

import { unsubscribe, subscribe } from 'node:diagnostics_channel'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import path from 'node:path'

import type {
  NativeTypescriptApi,
  NativeDiagnostic,
  NativeProgram,
} from '../../../types/source/native-typescript-api'
import type { TypeChecker } from '../../../core/typecheck/create-type-checker'

import { createNativeChecker } from '../../../core/typecheck/create-native-checker'
import { describeCheckerContract } from '../../helpers/describe-checker-contract'
import { resolveExport } from '../../../core/files/resolve-export'
import { locateTypescript } from '../../helpers/locate-typescript'

/**
 * Directory of the `typescript` whose compiler runs the tests of what each
 * checker promises, when it has an API for that, as 7.1 and later have.
 */
const TYPESCRIPT = locateTypescript()

/**
 * Path of the `tsconfig.json` of the project of the stand-in.
 */
const CONFIG = '/project/tsconfig.json'

/**
 * Name of the file the tests check.
 */
const PRICE = '/project/src/price.ts'

/**
 * Creates a stand-in for the API of TypeScript 7.1 whose compiler finds no
 * errors.
 *
 * @param options - Compiler options of the `tsconfig.json`.
 * @returns The API and the spies of what the checker asks for.
 */
function createStandIn(options: Record<string, unknown> = {}): {
  program: Record<keyof NativeProgram, ReturnType<typeof vi.fn>>
  compiler: Record<string, ReturnType<typeof vi.fn>>
  release: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.fn>
  typescript: NativeTypescriptApi
} {
  let program = {
    getSourceFileNames: vi.fn(() => ['/typescript/lib/lib.es5.d.ts', PRICE]),
    getDeclarationDiagnostics: vi.fn(() => []),
    getSyntacticDiagnostics: vi.fn(() => []),
    getSemanticDiagnostics: vi.fn(() => []),
    id: 'program-1',
  }
  let start = vi.fn()
  let release = vi.fn()
  let update = vi.fn(() => ({ getProgram: () => program, dispose: release }))
  let compiler = {
    parseConfigFile: vi.fn(() => ({
      projectReferences: [{ path: '/library' }],
      fileNames: [PRICE],
      errors: [],
      options,
    })),
    createSnapshot: vi.fn(() => ({
      operation: { createdPrograms: [program] },
      update,
    })),
    readConfigFile: vi.fn(() => ({})),
    close: vi.fn(),
  }
  return {
    typescript: {
      API: class {
        public parseConfigFile = compiler.parseConfigFile
        public readConfigFile = compiler.readConfigFile
        public createSnapshot = compiler.createSnapshot
        public close = compiler.close

        public constructor(settings: unknown) {
          start(settings)
        }
      },
      createFileSystemLayer: (files: unknown) => ({ files }),
      DiagnosticCategory: { Error: 1 },
    } as never,
    program: program as never,
    compiler,
    release,
    update,
    start,
  }
}

/**
 * Creates an error of the stand-in.
 *
 * @param code - Number of the error.
 * @param text - Its message.
 * @returns The error, over the first ten characters.
 */
function createError(code: number, text: string): NativeDiagnostic {
  return { category: 1, end: 10, pos: 0, text, code }
}

describe('createNativeChecker', () => {
  it('creates the program of the configuration with the options of the type check', () => {
    let { typescript, compiler, start } = createStandIn({
      allowUnreachableCode: true,
      strict: true,
    })

    let checker = createNativeChecker(typescript, CONFIG)

    expect(start).toHaveBeenCalledExactlyOnceWith({ cwd: '/project' })
    expect(compiler['parseConfigFile']).toHaveBeenCalledExactlyOnceWith(CONFIG)
    expect(compiler['createSnapshot']).toHaveBeenCalledExactlyOnceWith({
      createPrograms: [
        {
          compilerOptions: {
            disableSourceOfProjectReferenceRedirect: true,
            noFallthroughCasesInSwitch: false,
            allowUnreachableCode: false,
            noUnusedParameters: false,
            noImplicitReturns: false,
            allowUnusedLabels: true,
            noUnusedLocals: false,
            strict: true,
          },
          options: { projectReferences: [{ path: '/library' }] },
          rootFiles: [PRICE],
        },
      ],
    })
    expect(compiler['close']).not.toHaveBeenCalled()

    checker.dispose()

    expect(compiler['close']).toHaveBeenCalledExactlyOnceWith()
  })

  it('checks texts in snapshots of their own, in place of the files not restored', () => {
    let { typescript, program, release, update } = createStandIn()
    let checker = createNativeChecker(typescript, CONFIG)
    program.getSemanticDiagnostics.mockReturnValueOnce([
      createError(2322, "Type 'string' is not assignable to type 'number'."),
    ])

    expect(checker.find(PRICE)).toBe(PRICE)
    expect(checker.check(PRICE, 'one')).toStrictEqual({
      reached: ["TS2322: Type 'string' is not assignable to type 'number'."],
      errors: ["TS2322: Type 'string' is not assignable to type 'number'."],
      parsed: true,
    })
    expect(program.getDeclarationDiagnostics).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledExactlyOnceWith()

    checker.check('/project/src/total.ts', 'two')
    checker.restore(PRICE)
    checker.check('/project/src/total.ts', 'three')

    expect(update.mock.calls).toStrictEqual(
      [
        [[PRICE, 'one']],
        [
          [PRICE, 'one'],
          ['/project/src/total.ts', 'two'],
        ],
        [['/project/src/total.ts', 'three']],
      ].map(files => [
        { ensurePrograms: ['program-1'], fileSystem: { files } },
      ]),
    )
  })

  it('takes no answer of a compiler that ended before it released the snapshot', () => {
    let { typescript, release } = createStandIn()
    let checker = createNativeChecker(typescript, CONFIG)
    release.mockImplementationOnce(() => {
      throw new Error('Unexpected EOF.')
    })

    expect(() => checker.check(PRICE, 'one')).toThrow('Unexpected EOF.')
  })

  it('asks nothing of a compiler that ended after its last answer', async () => {
    let { typescript, program, update } = createStandIn()
    let child = null as ReturnType<typeof spawn> | null
    let checker = createNativeChecker(
      {
        ...typescript,
        API: class extends typescript.API {
          public constructor(settings: { cwd: string }) {
            super(settings)
            child = spawn(process.execPath, [
              '-e',
              '',
              '--',
              '--api',
              '--cwd',
              settings.cwd,
            ])
          }
        },
      },
      CONFIG,
    )
    await once(child!, 'exit')

    expect(() => checker.find(PRICE)).toThrow('The compiler has ended.')
    expect(() => checker.check(PRICE, 'one')).toThrow('The compiler has ended.')
    expect(program.getSourceFileNames).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('finds no declaration file', () => {
    let { typescript, program } = createStandIn()
    program.getSourceFileNames.mockReturnValueOnce([
      '/typescript/lib/lib.es5.d.ts',
      import.meta.filename,
    ])
    let checker = createNativeChecker(typescript, CONFIG)

    expect(checker.find('/typescript/lib/lib.es5.d.ts')).toBeNull()
    expect(checker.find(import.meta.filename)).toBe(import.meta.filename)
  })

  it('reads no types from a text that does not parse', () => {
    let { typescript, program } = createStandIn()
    let checker = createNativeChecker(typescript, CONFIG)
    program.getSyntacticDiagnostics.mockReturnValueOnce([
      createError(1109, 'Expression expected.'),
    ])

    expect(checker.check(PRICE, '(')).toStrictEqual({
      reached: ['TS1109: Expression expected.'],
      errors: ['TS1109: Expression expected.'],
      parsed: false,
    })
    expect(program.getSemanticDiagnostics).not.toHaveBeenCalled()
  })

  it.each(['declaration', 'composite'])(
    'counts the errors that keep declaration files from being built with %s',
    option => {
      let { typescript, program } = createStandIn({ [option]: true })
      let checker = createNativeChecker(typescript, CONFIG)
      program.getDeclarationDiagnostics.mockReturnValueOnce([
        createError(4094, "Property 'value' may not be private."),
      ])

      expect(checker.check(PRICE, 'one').errors).toStrictEqual([
        "TS4094: Property 'value' may not be private.",
      ])
    },
  )

  it('leaves out diagnostics that are not errors', () => {
    let { typescript, program } = createStandIn()
    let checker = createNativeChecker(typescript, CONFIG)
    program.getSemanticDiagnostics.mockReturnValueOnce([
      { ...createError(6385, "'price' is deprecated."), category: 2 },
    ])

    expect(checker.check(PRICE, 'one').errors).toStrictEqual([])
  })

  it.each([
    [
      'readConfigFile',
      { error: createError(1005, "',' expected.") },
      "TS1005: ',' expected.",
    ],
    [
      'parseConfigFile',
      {
        errors: [createError(5083, "Cannot read file '/project/base.json'.")],
        fileNames: [PRICE],
        options: {},
      },
      "TS5083: Cannot read file '/project/base.json'.",
    ],
  ])('ends the compiler when %s finds an error', (method, answer, error) => {
    let { typescript, compiler } = createStandIn()
    compiler[method]!.mockReturnValueOnce(answer)

    expect(() => createNativeChecker(typescript, CONFIG)).toThrow(
      `${CONFIG}: ${error}`,
    )
    expect(compiler['createSnapshot']).not.toHaveBeenCalled()
    expect(compiler['close']).toHaveBeenCalledExactlyOnceWith()
  })

  it.each(['parseConfigFile', 'createSnapshot'])(
    'throws the first error of a compiler that dies in %s, and ends it',
    method => {
      let { typescript, compiler } = createStandIn()
      compiler[method]!.mockImplementationOnce(() => {
        throw new Error('The compiler died.')
      })
      compiler['close']!.mockImplementationOnce(() => {
        throw new Error('write EPIPE')
      })

      expect(() => createNativeChecker(typescript, CONFIG)).toThrow(
        'The compiler died.',
      )
      expect(compiler['close']).toHaveBeenCalledExactlyOnceWith()
    },
  )

  it('restores texts and ends the compiler without an error once it died', () => {
    let { typescript, compiler, update } = createStandIn()
    let checker = createNativeChecker(typescript, CONFIG)
    update.mockImplementationOnce(() => {
      throw new Error('The compiler died.')
    })
    compiler['close']!.mockImplementationOnce(() => {
      throw new Error('write EPIPE')
    })

    expect(() => checker.check(PRICE, 'one')).toThrow('The compiler died.')
    expect(() => {
      checker.restore(PRICE)
      checker.dispose()
    }).not.toThrow()
    expect(compiler['close']).toHaveBeenCalledExactlyOnceWith()
  })

  describe.runIf(
    readFileSync(path.join(TYPESCRIPT, 'package.json'), 'utf8').includes(
      '"./sync"',
    ),
  )('with the compiler it starts', () => {
    let typescript: NativeTypescriptApi

    beforeAll(async () => {
      let [sync, fs] = await Promise.all(
        ['./sync', './fs'].map(
          async entry =>
            (await import(
              pathToFileURL(resolveExport(TYPESCRIPT, entry)).href
            )) as Partial<NativeTypescriptApi>,
        ),
      )
      typescript = { ...sync, ...fs } as NativeTypescriptApi
    })

    describeCheckerContract(config => createNativeChecker(typescript, config))

    it('asks nothing of the compiler once its process ended', async () => {
      let directory = path.resolve('test/fixtures/smoke/vitest')
      let processes: ChildProcess[] = []
      /**
       * Notes each process that starts meanwhile, the compiler among them.
       *
       * @param event - What Node.js tells of it.
       */
      function note(event: unknown): void {
        processes.push((event as { process: ChildProcess }).process)
      }
      subscribe('child_process', note)
      let checker: TypeChecker
      try {
        checker = createNativeChecker(
          typescript,
          path.join(directory, 'tsconfig.json'),
        )
      } finally {
        unsubscribe('child_process', note)
      }
      let compilers = processes.filter(
        ({ spawnargs }) =>
          spawnargs.includes('--api') && spawnargs.includes(directory),
      )

      expect(compilers).toHaveLength(1)

      compilers[0]!.kill('SIGKILL')
      await once(compilers[0]!, 'exit')

      expect(() => checker.find(PRICE)).toThrow('The compiler has ended.')
      expect(() => {
        checker.dispose()
      }).not.toThrow()
    })
  })
})
