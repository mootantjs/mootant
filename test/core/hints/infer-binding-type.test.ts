import { describe, expect, it } from 'vitest'

import type { InferredType } from '../../../types/hints/inferred-type'

import { createInferenceSnippet } from '../../helpers/create-inference-snippet'
import { inferBindingType } from '../../../core/hints/infer-binding-type'
import { findBinding } from '../../helpers/find-binding'

/**
 * Infers the first binding named `x` of a snippet.
 *
 * @param source - Text of the snippet.
 * @param file - Name of the file, which selects the language.
 * @returns The inferred type.
 */
function inferType(source: string, file = 'example.ts'): InferredType {
  let { inference } = createInferenceSnippet(source, file)
  return inferBindingType(findBinding(inference.scopes, 'x'), inference)
}

/**
 * Infers the kinds of the first binding named `x` of a snippet.
 *
 * @param source - Text of the snippet.
 * @param file - Name of the file, which selects the language.
 * @returns The inferred kinds, or null when unknown.
 */
function inferKinds(source: string, file?: string): readonly string[] | null {
  return inferType(source, file).kinds
}

describe('inferBindingType', () => {
  it.each([
    ['function x() {}', ['function']],
    ['class x {}', ['function']],
    ['let f = function x() {}', ['function']],
    ['enum x {}', ['object']],
    ['namespace x {}', ['object']],
    ["import x from 'm'", null],
    ['try {} catch (x) {}', null],
  ])('infers the declaration %s', (source, expected) => {
    expect(inferKinds(source)).toStrictEqual(expected)
  })

  it.each([
    ['function f(x: string) {}', ['string']],
    ['function f(x?: string) {}', ['string', 'undefined']],
    ['function f(x?: any) {}', null],
    ['function f(x?) {}', null],
    ['function f(x) {}', null],
    ['function f(...x) {}', ['array']],
    ['function f(...x: Set<string>) {}', ['object']],
    ['function f(x = 1) {}', ['number']],
    ['function f(x = y) {}', null],
    ['function f(x = undefined) {}', null],
    ["function f(x: string = 'a') {}", ['string']],
    ['function f(x = c ? 1 : undefined) {}', ['number']],
    ['function f({ x }) {}', null],
    ['function f({ x }: any) {}', null],
    ['function f({ x }: { x: number }) {}', ['number']],
    ['function f({ x }: { x?: number }) {}', ['number', 'undefined']],
    ['function f({ x = 100 }: { x?: number }) {}', ['number']],
    ['function f({ x = 1 }: { x: number | undefined }) {}', ['number']],
    [
      'function f({ x = undefined }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    ['function f({ x = 1 }: { x?: any }) {}', null],
    ['function f({ x = null }: { x?: number | null }) {}', ['null', 'number']],
    ['function f({ x = -1 }: { x?: number }) {}', ['number']],
    ['function f({ x = a * 2 }: { x?: number }) {}', ['number']],
    ['function f({ x = `a` }: { x?: string }) {}', ['string']],
    ['function f({ x = ([] as number[]) }: { x?: number[] }) {}', ['array']],
    ['function f({ x = {} }: { x?: { a?: number } }) {}', ['object']],
    ['function f({ x = () => {} }: { x?: () => void }) {}', ['function']],
    ['function f({ x = function () {} }: { x?: () => void }) {}', ['function']],
    ['function f({ x = class {} }: { x?: new () => object }) {}', ['function']],
    ['function f({ x = new Set() }: { x?: Set<string> }) {}', ['object']],
    ['function f({ x = void 0 }: { x?: number }) {}', ['number', 'undefined']],
    [
      'function f({ y = 1, x = y }: { x?: number; y?: number }) {}',
      ['number', 'undefined'],
    ],
    ['function f({ x = load() }: { x?: number }) {}', ['number', 'undefined']],
    [
      'function f({ x = c ? 1 : 2 }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      'const start = 0; function f({ x = start }: { x?: number }) {}',
      ['number'],
    ],
    [
      'const start = -1; function f({ x = (start as number) }: { x?: number }) {}',
      ['number'],
    ],
    [
      'const noop = () => {}; function f({ x = noop }: { x?: () => void }) {}',
      ['function'],
    ],
    [
      'function noop() {} function f({ x = noop }: { x?: () => void }) {}',
      ['function'],
    ],
    [
      'class Empty {} function f({ x = Empty }: { x?: new () => object }) {}',
      ['function'],
    ],
    [
      'let start = 0; function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      "import { start } from './start'; function f({ x = start }: { x?: number }) {}",
      ['number', 'undefined'],
    ],
    [
      'const zero = 0; const start = zero; function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      'const start = undefined; function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      'const start = load(); function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      'const { start } = { start: undefined }; function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    [
      'declare const start: number; function f({ x = start }: { x?: number }) {}',
      ['number', 'undefined'],
    ],
    ['function f({ x }: { x?: number } = {}) {}', ['number', 'undefined']],
    ['function f({ count: x }: { count: number }) {}', ['number']],
    [
      'function f({ user: { age: x } }: { user: { age: number } }) {}',
      ['number'],
    ],
    ['function f({ [key]: x }: { key: number }) {}', null],
    ['function f({ y: [x] }: { y: number[] }) {}', null],
    ['function f({ x }: { x }) {}', null],
    ['function f({ x }: { x(): void }) {}', null],
    ['function f({ x }: { [x]: number }) {}', null],
    ['interface Props { x: string[] }; let f = ({x}: Props) => x', ['array']],
    ['type Props = { x: string }; let f = ({x}: (Props)) => x', ['string']],
    [
      'type A = { x: number }; let f = ({x}: A & { y: boolean }) => x',
      ['number'],
    ],
    ['function f({x}: {x: string} & {x: string | number}) {}', null],
    ['function f({x}: {x: string | number} & {x: string}) {}', null],
    [
      'type A = { x?: number }; type B = { x: number }; function f({x}: A & B) {}',
      null,
    ],
    ['type A = { x: number }; function f({x}: A & A) {}', ['number']],
    [
      'interface A { x: number }; interface B extends A {}; let f = ({x}: B) => x',
      ['number'],
    ],
    [
      'interface A extends B {}; interface B extends A {}; let f = ({x}: A) => x',
      null,
    ],
    ['type A = A; let f = ({x}: A) => x', null],
    ['type A = { x: number }; function f<A>({x}: A) {}', null],
    ['type A = { x: number }; function f({x}: Readonly<A>) {}', null],
    ['type A = { x: number }; function f({x}: PropsWithChildren<A>) {}', null],
    ['function f({x}: React.Props) {}', null],
    ["import type { Props } from './props'; function f({x}: Props) {}", null],
    ['const f: FC<Props> = ({x}) => x', null],
    [
      'type Box<T> = T & { x?: number }; function f({ x }: Box<{ x: number }>) {}',
      null,
    ],
    ['function f({ a: [x] }) {}', null],
    ['function f([a, ...x]) {}', ['array']],
    ['function f({ a, ...x }) {}', ['object']],
    ['function f({ a, ...x }: { a: number; b: string }) {}', ['object']],
    ['function f([a, ...x]: number[]) {}', ['array']],
    ['function f({ a: [...x] }: { a: number[] }) {}', ['array']],
    ['function f({ a, ...x }: { a: number }): void; function f() {}', null],
    ['function f({ a: { ...x } }) {}', ['object']],
    ['function f({ x } = {}) {}', null],
    ['function f([...x] = []) {}', ['array']],
    ['function f(...[x]) {}', null],
    ['function f(...[...x]) {}', ['array']],
    ['class A { constructor(private x: number) {} }', ['number']],
    ['class A { constructor(public x = 1) {} }', ['number']],
  ])('infers the parameter in %s', (source, expected) => {
    expect(inferKinds(source)).toStrictEqual(expected)
  })

  it('infers a default that reads a long chain of defaults without following it', () => {
    let names = [
      'x',
      ...Array.from({ length: 1000 }, (_, index) => `a${index}`),
    ]
    let defaults = names.map((name, index) =>
      index < names.length - 1 ?
        `${name} = ${names[index + 1]}`
      : `${name} = 1`,
    )
    let members = names.map(name => `${name}?: number`)

    expect(
      inferKinds(
        `function f({ ${defaults.join(', ')} }: { ${members.join('; ')} }) {}`,
      ),
    ).toStrictEqual(['number', 'undefined'])
  })

  it.each([
    ['function f(x = 1) {}', null],
    ['function f(x = []) {}', null],
    ['function f(x = undefined) {}', null],
    ['function f(x = y) {}', null],
    ['function f([...x] = []) {}', ['array']],
  ])('infers the JavaScript parameter in %s', (source, expected) => {
    expect(inferKinds(source, 'example.js')).toStrictEqual(expected)
  })

  it.each([
    ['let x: string', ['string']],
    ['let x: string | null = null', ['null', 'string']],
    ['const x: number = y', ['number']],
    ['declare const x: boolean', ['boolean']],
    ['const x = 1', ['number']],
    ['const x = null', ['null']],
    ['const x = y', null],
    ['declare const x', null],
    ['{ using x = y }', null],
    ['{ using x = (1 as never) }', ['number']],
    ['let x = 1', ['number']],
    ["var x = 'a'", ['string']],
    ['let x = { a: 1 }', ['object']],
    [
      'let x = {}',
      [
        'array',
        'bigint',
        'boolean',
        'function',
        'number',
        'object',
        'promise',
        'string',
        'symbol',
      ],
    ],
    [
      'let x = ({})',
      [
        'array',
        'bigint',
        'boolean',
        'function',
        'number',
        'object',
        'promise',
        'string',
        'symbol',
      ],
    ],
    ['let x = {} as Foo', null],
    ['let x = <Foo>{}', null],
    ['let x = 1 as number | null', ['null', 'number']],
    ["let x = ('a' as const)", ['string']],
    ['const x = {} as Foo', ['object']],
    ['let x = null', null],
    ['let x = undefined', null],
    ['let x', null],
    ['let x = y', null],
    ['declare let x', null],
    ['for (const x in o);', ['string']],
    ['for (let x in o);', ['string']],
    ['for (var x in o);', ['string']],
    ['for (const x of o);', null],
    ['for (let x = 1; ; );', ['number']],
    ['const { x } = o', null],
    ['const [a, ...x] = [1]', null],
  ])('infers the variable in %s', (source, expected) => {
    expect(inferKinds(source)).toStrictEqual(expected)
  })

  it.each([
    ['let x = 1', ['null', 'number', 'undefined']],
    ["var x = 'a'", ['null', 'string', 'undefined']],
    ['let x = {}', ['null', 'object', 'undefined']],
    ['let x = null', null],
    ['let x', null],
    ['const x = 1', ['number']],
    ["let x = 1; x = 'a'", ['null', 'number', 'string', 'undefined']],
    ['let x = 1; x = load()', null],
    ["let x = 1; x ||= 'a'", ['null', 'number', 'string', 'undefined']],
    ["let x = 1; x &&= 'a'", ['null', 'number', 'string', 'undefined']],
    ['let x = 1; x ??= true', ['boolean', 'null', 'number', 'undefined']],
    ["let x = 'a'; x++", ['null', 'number', 'string', 'undefined']],
    ['let x = 1n; x--', ['bigint', 'null', 'number', 'undefined']],
    ["let x = 'a'; x += 1", ['null', 'number', 'string', 'undefined']],
    ['let x = 1; x += 2', ['null', 'number', 'undefined']],
    ['let x = 1; x += y', ['null', 'number', 'undefined']],
    ["let x = 1; x += 'a'", ['null', 'number', 'string', 'undefined']],
    ['let x = true; x *= 2', ['boolean', 'null', 'number', 'undefined']],
    ['let x = 1; [x] = o', null],
    ['let x = 1; for (x of o);', null],
  ])('infers the JavaScript variable in %s', (source, expected) => {
    expect(inferKinds(source, 'example.js')).toStrictEqual(expected)
  })

  it.each<[string, InferredType]>([
    ['function f(x: Date) {}', { className: 'Date', kinds: ['object'] }],
    ['function f(x: Set<string>) {}', { kinds: ['object'], className: 'Set' }],
    [
      'function f(x?: Date) {}',
      { kinds: ['object', 'undefined'], className: 'Date' },
    ],
    ['function f(x = new Date()) {}', { className: 'Date', kinds: ['object'] }],
    [
      'function f(x = c ? new Date() : undefined) {}',
      { className: 'Date', kinds: ['object'] },
    ],
    [
      'function f(x: Date | null = new Date()) {}',
      { kinds: ['null', 'object'], className: 'Date' },
    ],
    [
      'function f({ x }: { x: Date }) {}',
      { className: 'Date', kinds: ['object'] },
    ],
    [
      'function f({ x }: { x?: Date }) {}',
      { kinds: ['object', 'undefined'], className: 'Date' },
    ],
    [
      'function f({ x = new Date() }: { x?: Date }) {}',
      { className: 'Date', kinds: ['object'] },
    ],
    [
      'class A { constructor(private x: Date) {} }',
      { className: 'Date', kinds: ['object'] },
    ],
    ['function f(x = c ? new Date() : 1) {}', { kinds: ['number', 'object'] }],
    [
      'function f({ x = 1 }: { x?: Date | number }) {}',
      { kinds: ['number', 'object'] },
    ],
  ])('finds the class of the parameter in %s', (source, expected) => {
    expect(inferType(source)).toStrictEqual(expected)
  })

  it.each([
    'const x = new Date()',
    'let x = new Date(); x = startOfDay(x)',
    'let x: Date = load(); x = startOfDay(x)',
    'let x = load() as Date; x = startOfDay(x)',
  ])('finds the class of x in %s, whose writes are not read', source => {
    expect(inferType(source)).toStrictEqual({
      className: 'Date',
      kinds: ['object'],
    })
  })

  it.each([
    'let x = new Date()',
    'let x = new Date(); x = new Date(0)',
    'let x = new Date(); x ??= new Date(0)',
    'let x = new Date(); x = null',
    'let x = c ? new Date() : null; x = c ? undefined : new Date(0)',
  ])('finds the class of the JavaScript variable in %s', source => {
    expect(inferType(source, 'example.js')).toStrictEqual({
      kinds: ['null', 'object', 'undefined'],
      className: 'Date',
    })
  })

  it.each<[string, InferredType]>([
    [
      'let x = new Date(); x = new Map()',
      { kinds: ['null', 'object', 'undefined'] },
    ],
    [
      'let x = new Date(); x = new Date(0); x = {}',
      { kinds: ['null', 'object', 'undefined'] },
    ],
    ['let x = {}; x = new Date()', { kinds: ['null', 'object', 'undefined'] }],
    [
      'let x = new Date(); x -= 1',
      { kinds: ['null', 'number', 'object', 'undefined'] },
    ],
    [
      'let x = new Date(); x = startOfDay(x)',
      { knownKinds: ['null', 'object', 'undefined'], kinds: null },
    ],
    ['function f(x = new Date()) {}', { kinds: null }],
  ])('finds no class of the JavaScript name in %s', (source, expected) => {
    expect(inferType(source, 'example.js')).toStrictEqual(expected)
  })
})
