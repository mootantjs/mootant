import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { InferredType } from '../../../types/hints/inferred-type'
import type { ValueClass } from '../../../types/hints/value-class'

import { createInferenceSnippet } from '../../helpers/create-inference-snippet'
import { inferAnnotationType } from '../../../core/hints/infer-annotation-type'
import { findBinding } from '../../helpers/find-binding'

/**
 * Sorted kinds of a value that is anything but `null` and `undefined`.
 */
const NON_NULLISH = [
  'array',
  'bigint',
  'boolean',
  'function',
  'number',
  'object',
  'promise',
  'string',
  'symbol',
]

/**
 * Infers the annotation of the first binding named `x` in a snippet.
 *
 * @param source - Text of the snippet; it annotates `x`.
 * @returns The inferred type.
 */
function inferType(source: string): InferredType {
  let { inference } = createInferenceSnippet(source)
  let { identifier } = findBinding(inference.scopes, 'x')
  let wrapper = Reflect.get(identifier, 'typeAnnotation') as Node
  return inferAnnotationType(wrapper, inference)
}

/**
 * Infers the kinds of a type node of a snippet.
 *
 * @param source - Text of the snippet.
 * @param text - Text of the type node.
 * @param type - Value of the `type` property of the wanted node.
 * @returns The inferred kinds, or null when unknown.
 */
function inferNodeKinds(
  source: string,
  text: string,
  type: string,
): readonly string[] | null {
  let { inference, find } = createInferenceSnippet(source)
  return inferAnnotationType(find(text, type), inference).kinds
}

/**
 * Infers the kinds of the annotation of the first binding named `x` in a
 * snippet.
 *
 * @param source - Text of the snippet; it annotates `x`.
 * @returns The inferred kinds, or null when unknown.
 */
function inferKinds(source: string): readonly string[] | null {
  return inferType(source).kinds
}

describe('inferAnnotationType', () => {
  it.each([
    ['string', ['string']],
    ['number', ['number']],
    ['bigint', ['bigint']],
    ['boolean', ['boolean']],
    ['symbol', ['symbol']],
    ['undefined', ['undefined']],
    ['void', ['undefined']],
    ['null', ['null']],
    ['object', ['array', 'function', 'object', 'promise']],
    ['any', null],
    ['unknown', null],
    ['never', null],
    ["'a'", ['string']],
    ['1', ['number']],
    ['-1', ['number']],
    ['true', ['boolean']],
    ['1n', ['bigint']],
    ['-1n', ['bigint']],
    ['`a`', ['string']],
    [`\`a\${string}\``, ['string']],
    ['string[]', ['array']],
    ['[string, number]', ['array']],
    ['Array<string>', ['array']],
    ['ReadonlyArray<string>', ['array']],
    ['() => void', ['function']],
    ['new () => object', ['function']],
    ['Function', ['function']],
    ['{ a: string }', ['object']],
    ['{ [K in keyof T]: T[K] }', ['object']],
    ['Record<string, number>', ['object']],
    ['Map<string, number>', ['object']],
    ['Set<string>', ['object']],
    ['WeakMap<object, number>', ['object']],
    ['WeakSet<object>', ['object']],
    ['ReadonlyMap<string, number>', ['object']],
    ['ReadonlySet<string>', ['object']],
    ['Date', ['object']],
    ['RegExp', ['object']],
    ['Error', ['object']],
    ['Partial<T>', ['object']],
    ['Required<T>', ['object']],
    ["Pick<T, 'a'>", ['object']],
    ["Omit<T, 'a'>", ['object']],
    ['Promise<string>', ['promise']],
    ['PromiseLike<string>', ['promise']],
    ['Readonly<string[]>', ['array']],
    ['Readonly', null],
    ['readonly string[]', ['array']],
    ['(string)', ['string']],
    ['((string | null))', ['null', 'string']],
    ['NonNullable<string | null>', ['string']],
    ['NonNullable<null>', null],
    ['NonNullable<any>', null],
    ['String', ['string']],
    ['Number', ['number']],
    ['Boolean', ['boolean']],
    ['string | null', ['null', 'string']],
    ['string | any', null],
    ["string & { brand: 'id' }", ['string']],
    ["{ brand: 'id' } & 'a'", ['string']],
    [`\`a\${string}\` & { brand: 1 }`, ['string']],
    ['{ a: 1 } & { b: 2 }', ['object']],
    ['{ a: 1 } & {}', ['object']],
    ['{ a: 1 } & object', ['object']],
    ['{} & {}', null],
    ['(() => void) & { id: string }', ['function']],
    ['{ id: string } & (new () => object)', ['function']],
    ['string[] & { total: number }', ['array']],
    ['Promise<string> & { cancel(): void }', ['promise']],
    ['(() => void) & string[]', null],
    ['(() => void) & ({ a: 1 } | string[])', null],
    ['{ (e: number): void }', ['function']],
    ['{ new (): object }', ['function']],
    ['{ m(): void }', ['object']],
    ['{ a: 1 } & Foo<Bar>', null],
    ['{ a: 1 } & User', null],
    ['keyof T', ['number', 'string', 'symbol']],
    ['unique symbol', ['symbol']],
    ['User', null],
    ['Maybe<User>', null],
    ['NS.User', null],
    ['NS.Maybe<User>', null],
    ["T['a']", null],
    ['T extends string ? 1 : 2', null],
    ["import('m').T", null],
    ['typeof window', null],
    ['typeof a.b', null],
  ])('infers the annotation %s', (type, expected) => {
    expect(inferKinds(`let x: ${type}`)).toStrictEqual(expected)
  })

  it.each(['{}', 'Object', 'NonNullable<{}>'])(
    'infers the annotation %s as any non-nullish value',
    type => {
      expect(inferKinds(`let x: ${type}`)).toStrictEqual(NON_NULLISH)
    },
  )

  it.each([
    'interface User {} let x: User',
    'function f<T extends {}>(x: T) {}',
    'function f<T extends Object>(x: T) {}',
    'type Empty = {}; let x: Empty',
  ])('infers the annotation of x in %s as any non-nullish value', source => {
    expect(inferKinds(source)).toStrictEqual(NON_NULLISH)
  })

  it.each([
    ['let x: Object | null', [...NON_NULLISH, 'null']],
    [
      'function f<T extends {}>(x: T | undefined) {}',
      [...NON_NULLISH, 'undefined'],
    ],
  ])(
    'infers the annotation of x in %s with nullish kinds',
    (source, expected) => {
      expect(inferKinds(source)).toStrictEqual(expected.toSorted())
    },
  )

  it.each([
    ['let a = 1; let x: typeof a', ['number']],
    ['let x: typeof x', null],
    ['let a: typeof b; let b: typeof a; let x: typeof a', null],
    [
      'interface User { name: string } type MaybeUser = User | null; let x: MaybeUser',
      ['null', 'object'],
    ],
    ['type A = B; type B = A; let x: A', null],
    ['type L = { next: L } | null; let x: L', ['null', 'object']],
    ['type Maybe<T> = T | null; let x: Maybe<string>', null],
    ['type Maybe<T extends string> = T | null; let x: Maybe<string>', null],
    ['interface User { name: string } let x: User', ['object']],
    ['interface Admin extends User {} let x: Admin', ['object']],
    ['interface Handler { (e: number): void } let x: Handler', ['function']],
    [
      'interface Factory extends Base { new (): object } let x: Factory',
      ['function'],
    ],
    ['type Handler = { (e: number): void }; let x: Handler', ['function']],
    [
      'interface A { (e: number): void } interface B extends A { id: string } let x: B',
      ['function'],
    ],
    ['interface B extends Function { id: string } let x: B', ['function']],
    ['interface B extends Array<number> { id: string } let x: B', ['array']],
    ['interface B extends ReadonlyArray<number> {} let x: B', ['array']],
    [
      "import type { Array } from './list'; interface B extends Array<number> {} let x: B",
      ['object'],
    ],
    [
      "import type { Function } from './api'; interface B extends Function {} let x: B",
      ['object'],
    ],
    [
      'namespace N { import Array = Api.List; interface B extends Array {} let x: B }',
      ['object'],
    ],
    [
      'interface A extends B { id: string } interface B extends A {} let x: A',
      ['object'],
    ],
    ['interface B extends Base { id: string } let x: B', ['object']],
    ['interface B extends ns.Base { id: string } let x: B', ['object']],
    [
      'interface A { id: string } interface B extends A {} let x: B',
      ['object'],
    ],
    ['class User {} let x: User', ['object']],
    ['enum E { A, B } let x: E', ['number']],
    ["enum E { A = 'a', B = `b` } let x: E", ['string']],
    ["enum E { A = 'a', B = 1 } let x: E", ['number', 'string']],
    ['enum E { A = 1, B = f() } let x: E', ['number']],
    ['type Promise = string; let x: Promise', ['string']],
    ['type T = string; function f<T>(x: T) {}', null],
    ['function f<T extends string>(x: T) {}', ['string']],
    ['function f<T>(x: T) {}', null],
    [
      'interface User { name: string } function f<T extends User | undefined>(x: T) {}',
      ['object', 'undefined'],
    ],
    ['function f<T extends U, U extends T>(x: T) {}', null],
    [
      'function f<T extends string>() { function g<T extends number>(x: T) {} }',
      ['number'],
    ],
    [
      'function f<T extends string>(x: T) { function g<T extends number>() {} }',
      ['string'],
    ],
    ['function g<T extends number>() {} function f(x: T) {}', null],
    [
      'type T = string; function f() { type T = string | null; let x: T }',
      ['null', 'string'],
    ],
    ['function f() { type T = string } let x: T', null],
    ['let x: T; type T = number', ['number']],
    ['class A<T extends boolean> { m(x: T) {} }', ['boolean']],
  ])('infers the annotation of x in %s', (source, expected) => {
    expect(inferKinds(source)).toStrictEqual(expected)
  })

  it.each([
    {
      source: 'function f(): string {}',
      type: 'TSTypeAnnotation',
      expected: ['string'],
      text: ': string',
    },
    {
      source: 'function f(): string {}',
      type: 'TSStringKeyword',
      expected: ['string'],
      text: 'string',
    },
    {
      source: 'function f(x): x is string {}',
      type: 'TSTypePredicate',
      expected: ['boolean'],
      text: 'x is string',
    },
    {
      source: 'function f(x): asserts x {}',
      type: 'TSTypePredicate',
      expected: ['undefined'],
      text: 'asserts x',
    },
    {
      source: 'function f(x): asserts x is string {}',
      text: 'asserts x is string',
      type: 'TSTypePredicate',
      expected: ['undefined'],
    },
    {
      source: 'let p: Promise<number>',
      type: 'TSNumberKeyword',
      expected: ['number'],
      text: 'number',
    },
    {
      source: 'class A { m(): this { return this } }',
      type: 'TSThisType',
      expected: null,
      text: 'this',
    },
    { source: 'let a = 1', type: 'Literal', expected: null, text: '1' },
    { source: 'let a = 1', type: 'Identifier', expected: null, text: 'a' },
  ])('infers $source at $text', ({ expected, source, text, type }) => {
    expect(inferNodeKinds(source, text, type)).toStrictEqual(expected)
  })

  it.each<[string, ValueClass]>([
    ['Date', 'Date'],
    ['Map<string, number>', 'Map'],
    ['Set<string>', 'Set'],
    ['Readonly<Date>', 'Date'],
    ['Readonly<Map<string, number>>', 'Map'],
    ['Readonly<Set<string>>', 'Set'],
    ['NonNullable<Date | null>', 'Date'],
    ['Map<string, number> | Map<number, string>', 'Map'],
    ["Date & { brand: 'day' }", 'Date'],
    ["{ brand: 'day' } & Date", 'Date'],
    ['Date & object', 'Date'],
  ])('finds the class of the annotation %s', (type, className) => {
    expect(inferType(`let x: ${type}`)).toStrictEqual({
      kinds: ['object'],
      className,
    })
  })

  it.each<[string, InferredType]>([
    ['Date | null', { kinds: ['null', 'object'], className: 'Date' }],
    [
      'null | Set<string> | undefined',
      { kinds: ['null', 'object', 'undefined'], className: 'Set' },
    ],
  ])('finds the class of the nullable annotation %s', (type, expected) => {
    expect(inferType(`let x: ${type}`)).toStrictEqual(expected)
  })

  it.each<[string, InferredType]>([
    ['Date | Map<string, Date>', { kinds: ['object'] }],
    ['Date | string', { kinds: ['object', 'string'] }],
    ['Date | { time: number }', { kinds: ['object'] }],
    ['Date | User', { knownKinds: ['object'], kinds: null }],
    ['Date[]', { kinds: ['array'] }],
    ['Date & Map<string, Date>', { kinds: ['object'] }],
    ['Map<string, Date> & Date', { kinds: ['object'] }],
    ['Date & string[]', { kinds: ['array'] }],
    ['Date & User', { kinds: null }],
    ['Partial<Date>', { kinds: ['object'] }],
    ['ReadonlyMap<string, number>', { kinds: ['object'] }],
    ['ReadonlySet<string>', { kinds: ['object'] }],
    ['Readonly<ReadonlySet<string>>', { kinds: ['object'] }],
    ['WeakMap<object, number>', { kinds: ['object'] }],
    ['Error', { kinds: ['object'] }],
    ['null', { kinds: ['null'] }],
  ])('finds no class of the annotation %s', (type, expected) => {
    expect(inferType(`let x: ${type}`)).toStrictEqual(expected)
  })

  it.each<[string, InferredType]>([
    ['type Day = Date; let x: Day', { className: 'Date', kinds: ['object'] }],
    [
      'function f<T extends Date>(x: T) {}',
      { className: 'Date', kinds: ['object'] },
    ],
    [
      'let day: Date; let x: typeof day',
      { className: 'Date', kinds: ['object'] },
    ],
    ['type Date = string; let x: Date', { kinds: ['string'] }],
    ['class Date {} let x: Date', { kinds: ['object'] }],
    ['let day = class Date { f(x: Date) {} }', { kinds: ['object'] }],
    [
      'let day = class Date {}; let x: Date',
      { className: 'Date', kinds: ['object'] },
    ],
    [
      'type User = string; let a = class User { f(x: User) {} }',
      { kinds: ['object'] },
    ],
    [
      'let list = class Array { f() { interface B extends Array {} let x: B } }',
      { kinds: ['object'] },
    ],
    ['interface Date { day: number } let x: Date', { kinds: ['object'] }],
    [
      'interface Day extends Date { zone: string } let x: Day',
      { kinds: ['object'] },
    ],
    ['function f<Date>(x: Date) {}', { kinds: null }],
  ])('resolves the class of x in %s', (source, expected) => {
    expect(inferType(source)).toStrictEqual(expected)
  })

  it.each([
    "import type { Date } from './api'; let x: Date",
    "import { type Date } from './api'; let x: Date",
    "import { Date } from './api'; let x: Date",
    "import { IsoDate as Date } from './api'; let x: Date",
    "import type Date from './api'; let x: Date",
    "import Date = require('./api'); let x: Date",
    "import { Map } from 'immutable'; let x: Map<string, number>",
    "import type { Record } from 'immutable'; let x: Record<string, number>",
    "import type { Error } from './api'; let x: Error",
    "import type { Object } from './api'; let x: Object",
    "import type { Readonly } from './api'; let x: Readonly<Date>",
    "import type { NonNullable } from './api'; let x: NonNullable<Date>",
    'namespace N { import Date = Api.Date; let x: Date }',
    'namespace N { export import Date = Api.Date; let x: Date }',
    'type Map = string; namespace N { import Map = Api.Map; let x: Map }',
    "import type { Date } from './api'; namespace N { f() } namespace N { let x: Date }",
  ])('leaves the imported type of x unknown in %s', source => {
    expect(inferType(source)).toStrictEqual({ kinds: null })
  })

  it.each([
    "import type { Day } from './api'; let x: Date",
    "import type { Date as IsoDate } from './api'; let x: Date",
    'namespace N { import Date = Api.Date } let x: Date',
    'namespace N { f() } namespace N { let x: Date }',
  ])('finds the class of x in %s, where no import declares it', source => {
    expect(inferType(source)).toStrictEqual({
      className: 'Date',
      kinds: ['object'],
    })
  })
})
