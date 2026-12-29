import type { CallExpression } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { getCalledFunction } from '../../../../core/mutators/shared/get-called-function'
import { createTestContext } from '../../../helpers/create-test-context'

/**
 * Finds the function that the first call with the arguments `(from, to)` in a
 * snippet runs.
 *
 * @param source - Text of the snippet.
 * @param file - File name, whose extension selects the language.
 * @returns Text of the function, or null when none is found.
 */
function readCalledFunction(source: string, file?: string): string | null {
  let { context, find } = createTestContext(source, { file })
  let { sourceCode } = context
  let call: CallExpression
  let nth = 0
  do {
    call = find('CallExpression', undefined, nth)
    nth++
  } while (!sourceCode.getText(call).endsWith('(from, to)'))
  let called = getCalledFunction(call, context)
  return called && sourceCode.getText(called)
}

describe('getCalledFunction', () => {
  it.each([
    ['function link(a, b) {} link(from, to)', 'function link(a, b) {}'],
    ['link(from, to); function link(a, b) {}', 'function link(a, b) {}'],
    [
      'export default function link(a, b) {} link(from, to)',
      'function link(a, b) {}',
    ],
    ['const link = (a, b) => a; link(from, to)', '(a, b) => a'],
    ['const link = ((a, b) => a); link(from, to)', '(a, b) => a'],
    ['const link = function (a) {}; link(from, to)', 'function (a) {}'],
    ['const onMove = (a, b) => a; onMove?.(from, to)', '(a, b) => a'],
    ['const link = (a, b) => a; (link)(from, to)', '(a, b) => a'],
    [
      'let start = function link(a) { link(from, to) }',
      'function link(a) { link(from, to) }',
    ],
    [
      'function link(a) {} { let link = (b) => b } link(from, to)',
      'function link(a) {}',
    ],
  ])('finds the function called by name in %s', (source, expected) => {
    expect(readCalledFunction(source)).toBe(expected)
  })

  it.each([
    'link(from, to)',
    "import { link } from './link'; link(from, to)",
    'let link = (a, b) => a; link(from, to)',
    'var link = (a, b) => a; link(from, to)',
    'function link(a, b) {} link = other; link(from, to)',
    'function start(link) { link(from, to) }',
    'const link = other; link(from, to)',
    'const { link } = { link: (a, b) => a }; link(from, to)',
    'const { link } = (a, b) => a; link(from, to)',
    'const link: (a: string, b: string) => string = (a, b = a) => b; link(from, to)',
    'const link: Link = (a, b = a) => b; link(from, to)',
    'for (const link of links) link(from, to)',
    'class Link {} Link(from, to)',
    [
      'function link(a: string): void',
      'function link(a: string, b?: string) {}',
      'link(from, to)',
    ].join('\n'),
    'declare function link(a: string, b?: string): void; link(from, to)',
    'declare const link = (a, b) => a; link(from, to)',
    'const api = { link(a, b) {} }; api.link(from, to)',
    'getLink()(from, to)',
  ])('finds no function called by name in %s', source => {
    expect(readCalledFunction(source)).toBeNull()
  })

  it.each([
    'class A { link(a, b) {} start() { this.link(from, to) } }',
    'class A { start() { (this).link(from, to) } link(a, b) {} }',
    'class A { link(a, b) {} start() { this.link?.(from, to) } }',
    'class A { link(a, b) {} start(x = this.link(from, to)) {} }',
    'class A { link(a, b) {} constructor() { this.link(from, to) } }',
    'class A { link(a, b) {} get size() { return this.link(from, to) } }',
    'class A { link(a, b) {} start = this.link(from, to) }',
    'class A { link(a, b) {} start = () => this.link(from, to) }',
    'class A { link(a, b) {} accessor start = this.link(from, to) }',
    'class A { link(a, b) {} start() { run(() => () => this.link(from, to)) } }',
    'class A { link(a, b) { this.link(from, to) } }',
    'class A { #link(a) {} link(a, b) {} start() { this.link(from, to) } }',
    'class A { static link(a) {} link(a, b) {} start() { this.link(from, to) } }',
    'class A { [link](a) {} link(a, b) {} start() { this.link(from, to) } }',
    'class A { static { run() } link(a, b) {} start() { this.link(from, to) } }',
    "class A { 'link'(a, b) {} start() { this.link(from, to) } }",
    "class A { ['link'](a, b) {} start() { this.link(from, to) } }",
    "class A { 'other'(a) {} 1(a) {} link(a, b) {} start() { this.link(from, to) } }",
    'class A { link(a, b) {} start() { return class { [this.link(from, to)]() {} } } }',
    'class A { link(a, b) {} start() { return class { [this.link(from, to)] = 1 } } }',
    'let A = class { link(a, b) {} start() { this.link(from, to) } }',
  ])('finds the method of the class in %s', source => {
    expect(readCalledFunction(source)).toMatch(/^\(a, b\) \{/u)
  })

  it.each([
    'class A { link(a) {} #link(a, b) {} start() { this.#link(from, to) } }',
    "class A { '#link'(a) {} #link(a, b) {} start() { this.#link(from, to) } }",
    'class A { #other(a) {} #link(a, b) {} start() { this.#link(from, to) } }',
  ])('tells a private name from any other in %s', source => {
    expect(readCalledFunction(source)).toBe('(a, b) {}')
  })

  it.each([
    'class A { start() { this.link(from, to) } }',
    'class A { link(a, b) {} static start() { this.link(from, to) } }',
    'class A { link(a, b) {} static start = this.link(from, to) }',
    'class A { link(a, b) {} static { this.link(from, to) } }',
    'class A { static link(a, b) {} start() { this.link(from, to) } }',
    'class A { link = (a, b) => a; start() { this.link(from, to) } }',
    'class A { get link() { return run } start() { this.link(from, to) } }',
    'class A { set link(a) {} start() { this.link(from, to) } }',
    'class A { link(a, b) {} link = run; start() { this.link(from, to) } }',
    'class A { #link(a, b) {} start() { this.link(from, to) } }',
    "class A { 'link'(a: string): void; link(a: string, b?: string) {} start() { this.link(from, to) } }",
    "class A { ['link'](a: string): void; link(a: string, b?: string) {} start() { this.link(from, to) } }",
    "class A { link(a: string): void; 'link'(a: string, b?: string) {} start() { this.link(from, to) } }",
    "class A { '#link'(a, b) {} start() { this.link(from, to) } }",
    'class A { [link](a, b) {} start() { this.link(from, to) } }',
    'class A { constructor(a, b) {} start() { this.constructor(from, to) } }',
    'class A { link(a: string): void; link(a: string, b?: string) {} start() { this.link(from, to) } }',
    'abstract class A { abstract link(a: string, b?: string): void; start() { this.link(from, to) } }',
    'class A { link?(a: string, b?: string): void; start() { this.link(from, to) } }',
    'class A { link(a, b) {} start() { run(function () { this.link(from, to) }) } }',
    'class A { link(a, b) {} start() { function run() { this.link(from, to) } } }',
    'class A { link(a, b) {} start() { return { run() { this.link(from, to) } } } }',
    'class A { link(a, b) {} start() { return class { run() { this.link(from, to) } } } }',
    'class A { link(a, b) {} start(other) { other.link(from, to) } }',
    'class A { link(a, b) {} start() { this[link](from, to) } }',
    'class A { link(a, b) {} start() { super.link(from, to) } }',
    'this.link(from, to)',
  ])('finds no method of the class in %s', source => {
    expect(readCalledFunction(source)).toBeNull()
  })

  it('reads JavaScript', () => {
    expect(
      readCalledFunction('function link(a, b) {} link(from, to)', 'example.js'),
    ).toBe('function link(a, b) {}')
  })
})
