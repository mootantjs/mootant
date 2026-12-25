import type { ResolveRequest, ModuleText, BunApi } from 'bun'

import { describe, expect, it } from 'vitest'

import { isEsModule } from '../../../../adapters/bun/preload/is-es-module'

/**
 * Module of the tests, whose text only a fake parser reads.
 */
const MODULE = { contents: 'text', loader: 'ts' } as const

/**
 * Makes the part of the object `Bun` that parses modules.
 *
 * @param scan - Gives what the parser finds in every text, or throws.
 * @returns The part, and the options that its parsers were made with.
 */
function createParser(
  scan: () => {
    imports: { kind: ResolveRequest['kind'] }[]
    exports: string[]
  },
): Pick<BunApi, 'Transpiler'> & { asked: unknown[] } {
  let asked: unknown[] = []
  class Transpiler {
    public constructor(options: unknown) {
      asked.push(options)
    }
  }
  Object.assign(Transpiler.prototype, { scan })
  return { Transpiler: Transpiler as never, asked }
}

describe('isEsModule', () => {
  it.each<[string, string[], ResolveRequest['kind'][]]>([
    ['exports', ['a'], []],
    ['imports', [], ['require-call', 'import-statement']],
  ])('takes a text that %s something for one', (_name, exports, kinds) => {
    let parser = createParser(() => ({
      imports: kinds.map(kind => ({ kind })),
      exports,
    }))

    expect(isEsModule(parser, MODULE)).toBe(true)
  })

  it.each<[ModuleText['loader'], boolean]>([
    ['jsx', false],
    ['tsx', true],
    ['ts', true],
  ])(
    'asks for the imports that stay in a text of the loader %s',
    (loader, trimUnusedImports) => {
      let parser = createParser(() => ({ exports: [], imports: [] }))
      isEsModule(parser, { ...MODULE, loader })

      expect(parser.asked).toStrictEqual([{ trimUnusedImports, loader }])
    },
  )

  it.each<[string, ResolveRequest['kind'][]]>([
    ['does neither', []],
    ['only calls for others', ['require-call', 'dynamic-import']],
  ])('cannot tell of a text that %s', (_name, kinds) => {
    let parser = createParser(() => ({
      imports: kinds.map(kind => ({ kind })),
      exports: [],
    }))

    expect(isEsModule(parser, MODULE)).toBe(false)
  })

  it('does not take a text with a syntax error for one', () => {
    let parser = createParser(() => {
      throw new SyntaxError('Unexpected end of file')
    })

    expect(isEsModule(parser, MODULE)).toBe(false)
  })
})
