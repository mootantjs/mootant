import type { ArrowFunctionExpression } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { isSymmetric } from '../../../../core/mutators/shared/is-symmetric'
import { createTestContext } from '../../../helpers/create-test-context'

/**
 * Asks whether the first two arguments of the first arrow function of a snippet
 * may change places.
 *
 * @param source - Text of the snippet.
 * @param index - Position of the first of the two arguments; 0 when omitted.
 * @returns The answer of the rule.
 */
function check(source: string, index = 0): boolean {
  let { context, find } = createTestContext(source, { file: 'example.tsx' })
  let called: ArrowFunctionExpression = find('ArrowFunctionExpression')
  return isSymmetric(called, index, context)
}

describe('isSymmetric', () => {
  it.each([
    '(a: T, b: T) => a === b',
    '(a: T, b: T) => a !== b',
    '(a: T, b: T) => a == b',
    '(a: T, b: T) => a != b',
    '(a: T, b: T) => a * b',
    '(a: T, b: T) => a & b',
    '(a: T, b: T) => a | b',
    '(a: T, b: T) => a ^ b',
    '(a: string, b: string) => a.trim() !== b.trim()',
    '(a: T, b: T) => (a as string) === b!',
    '(a: T, b: T) => read<A>(a) === read<B>(b)',
    '(a: T, b: T) => run((): A => a) === run(() => b)',
    '(a: T, b: T) => run(<A,>() => a) === run(<B,>() => b)',
    '(a: T, b: T) => run(([]: A) => a) === run(([]: B) => b)',
    '(a: T, b: T) => a.x === b.x',
    '(a: T, b: T) => a?.x === b?.x',
    '(a: T, b: T) => a[0] === b[0]',
    `(a: T, b: T) => \`<\${a}>\` === \`<\${b}>\``,
    '(a: T, b: T) => /x/u.test(a) === /x/u.test(b)',
    '(a: T, b: T) => { return a === b }',
    '(a: T, b: T) => { if (a === b) { return 1 } return 2 }',
    '(a: T, b: T) => { let same = a === b; return same }',
    '(a: T, b: T) => <A same={a === b} />',
    '(a: T, b: T) => {}',
    '(a: T, b: T) => now()',
    '(a: T, b: T) => run((a: T, b: T) => [a, b])',
  ])('accepts equal, multiplied or unused arguments: %s', source => {
    expect(check(source)).toBe(true)
  })

  it.each([
    '(a: number, b: number) => a + b',
    '(a: bigint, b: bigint) => a + b',
    '(a: number, b: number) => (a + b) / 2',
    '(a: number, b: number) => a.x * 2 + b.x * 2',
  ])('accepts a sum of numbers: %s', source => {
    expect(check(source)).toBe(true)
  })

  it.each([
    '(a: T, b: T) => a.from < b.to && b.from < a.to',
    '(a: T, b: T) => !a || !b',
    '(a: T, b: T) => (!a && (!b)) || a === b',
    '(a: T, b: T) => a === null || b === null || a.id === b.id',
    '(a: T, b: T) => a instanceof A && b instanceof A',
    "(a: T, b: T) => 'x' in a && 'x' in b",
  ])('accepts a chain of comparisons and negations: %s', source => {
    expect(check(source)).toBe(true)
  })

  it.each([
    '(a: number, b: number) => Math.max(a, b)',
    '(a: number, b: number) => Math.min(1, a, b)',
    '(a: number, b: number) => (Math).max(...a, ...b)',
  ])('accepts the arguments of Math.max and Math.min: %s', source => {
    expect(check(source)).toBe(true)
  })

  it('judges each pair of parameters on its own', () => {
    let clamp =
      '(value: number, min: number, max: number) => Math.min(max, Math.max(min, value))'

    expect(check(clamp, 0)).toBe(true)
    expect(check(clamp, 1)).toBe(false)
  })

  it.each([
    '(a: string, b: string) => a + b',
    '(a: T, b: T) => a + b',
    '(a: number, b: string) => a + b',
    '(a: string, b: number) => a + b',
    '(a: number, b: number) => a - b',
    '(a: number, b: number) => a / b',
    '(a: number, b: number) => a ** b',
    '(a: number, b: number) => a < b',
    '(a: T, b: T) => a in b',
  ])('refuses an operator that tells its sides apart: %s', source => {
    expect(check(source)).toBe(false)
  })

  it.each([
    '(a: T, b: T) => a && b',
    '(a: T, b: T) => a || b',
    '(a: T, b: T) => a ?? b',
    '(a: T, b: T) => !a && b',
    '(a: T, b: T) => !c || a || b',
    '(a: T, b: T) => !a && a === b',
    '(a: T, b: T) => a.x === b.x && a.y',
    '(a: T, b: T) => a === null || a.id === b.id',
  ])('refuses a chain whose value depends on the order: %s', source => {
    expect(check(source)).toBe(false)
  })

  it.each([
    '(a: T, b: T) => a',
    '(a: T, b: T) => a.a === b.b',
    '(a: T, b: T) => a.x === b.y',
    '(a: T, b: T) => a.x === b[0]',
    '(a: T, b: T) => a?.x === b.x',
    '(a: T, b: T) => a[0] === b[1]',
    '(a: T, b: T) => a === 1 && b === 2',
    `(a: T, b: T) => \`<\${a}>\` === \`(\${b})\``,
    '(a: T, b: T) => /x/u.test(a) === /x/iu.test(b)',
    '(a: T, b: T) => -a === +b',
    '(a: T, b: T) => read(a) === read(b, 1)',
    '(a: T, b: T) => (a & 1) === (b | 1)',
    '(a: T, b: T) => (a & 1) === (b - 1)',
    '(a: T, b: T) => [a, b]',
    '(a: T, b: T) => ({ a, b })',
    '(a: T, b: T) => ({ from: a, to: b })',
    '(a: T, b: T) => send(a, b)',
    '(a: T, b: T) => isEqual(a, b)',
    '(a: T, b: T) => a.isEqual(b)',
    '(a: T, b: T) => { a = b }',
    '(a: T, b: T) => { a.run(); b.run() }',
    '(A: T, B: T) => <A />',
    '(A: T, B: T) => [<A.x />, <B.x />]',
  ])('refuses arguments that do different things: %s', source => {
    expect(check(source)).toBe(false)
  })

  it.each([
    '(a: number, b: number) => max(a, b)',
    '(a: number, b: number) => Math.pow(a, b)',
    '(a: number, b: number) => Math[max](a, b)',
    '(a: number, b: number) => stats.max(a, b)',
    '(a: number, b: number) => Math.max(a) - Math.min(b)',
    'let Math = stats; let f = (a: number, b: number) => Math.max(a, b)',
  ])('refuses any other call: %s', source => {
    expect(check(source)).toBe(false)
  })

  it.each([
    '({ x }: T, b: T) => 1',
    '(a: T, { x }: T) => 1',
    '(a: T = c, b: T = c) => a === b',
    '(a: T, ...b: T[]) => 1',
    '(a: T) => a',
  ])('refuses parameters that are not two plain names: %s', source => {
    expect(check(source)).toBe(false)
  })

  it('compares the other parameters too', () => {
    expect(check('(a: T, b: T, c = 1, { d }: T, ...e: T[]) => 1')).toBe(true)
    expect(check('(a: T, b: T, same = a === b) => same')).toBe(true)
    expect(check('(a: T, b: T, first = a) => first')).toBe(false)
  })

  it.each([
    'function f(a: T, b: T) { return arguments[0] }',
    'function f(a: T, b: T) { return () => (arguments)[0] }',
    'function f(a: T, b: T) { return { arguments } }',
    'function f(a: T, b: T, first = arguments[0]) { return first }',
  ])('refuses a function that reads its arguments: %s', source => {
    let { context, find } = createTestContext(source)

    expect(isSymmetric(find('FunctionDeclaration'), 0, context)).toBe(false)
  })

  it.each([
    'function f(a: T, b: T) { return a.arguments === b.arguments }',
    'function f(a: T, b: T) { return { arguments: a === b } }',
    'function f(a: { arguments: T }, b: { arguments: T }) { return a === b }',
    'function f(a: T, b: T) { return function () { return arguments[0] } }',
    'function f(a: T, b: T) { function g() { return arguments[0] } return g }',
  ])('accepts other names and functions with arguments: %s', source => {
    let { context, find } = createTestContext(source)

    expect(isSymmetric(find('FunctionDeclaration'), 0, context)).toBe(true)
  })

  it('counts positions without the type of this', () => {
    let { context, find } = createTestContext(
      'function f(this: T, a: T, b: T) { return a === b }',
    )

    expect(isSymmetric(find('FunctionDeclaration'), 0, context)).toBe(true)
  })

  it('does not look at the order in which the operands run', () => {
    expect(check('(a: T, b: T) => save(a) === 1 && save(b) === 1')).toBe(true)
  })

  it('compares a wide function and refuses one that is too deep', () => {
    let [short, long, wide] = [
      `${'1 + '.repeat(90)}a * b`,
      `${'1 + '.repeat(2000)}a * b`,
      `[${'1, '.repeat(2000)}a * b]`,
    ].map(body => check(`(a: number, b: number) => ${body}`))

    expect(short).toBe(true)
    expect(long).toBe(false)
    expect(wide).toBe(true)
  })

  it('compares a chain of any length', () => {
    let operands = Array.from(
      { length: 2000 },
      (_, index) => `a.k${index} === b.k${index}`,
    )

    expect(check(`(a: T, b: T) => ${operands.join(' || ')}`)).toBe(true)
  })
})
