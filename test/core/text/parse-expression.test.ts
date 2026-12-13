import { describe, expect, it } from 'vitest'

import { parseExpression } from '../../../core/text/parse-expression'

/**
 * Plain function of a sloppy script, where `await` and `yield` are names.
 */
const SCRIPT = { sourceType: 'script', generator: false, async: false } as const

describe('parseExpression', () => {
  it('parses an expression in parentheses', () => {
    expect(parseExpression('1 + 2', 'js')).toMatchObject({
      expression: { type: 'BinaryExpression', operator: '+' },
      type: 'ParenthesizedExpression',
    })
    expect(parseExpression('n as number', 'ts')).toMatchObject({
      expression: { type: 'TSAsExpression' },
    })
  })

  it('rejects text that is not one expression', () => {
    expect(parseExpression('1 +', 'js')).toBeNull()
    expect(parseExpression('1); f(', 'js')).toBeNull()
    expect(parseExpression('n as number', 'js')).toBeNull()
    expect(parseExpression('1) } m() { (2', 'js')).toBeNull()
    expect(parseExpression('a) + (b', 'js')).toBeNull()
    expect(parseExpression('a) // note', 'js')).toBeNull()
    expect(parseExpression('1) }\nfunction other() { (2', 'js')).toBeNull()
  })

  it('reads await, yield and super as in an async generator function by default', () => {
    expect(parseExpression('a + (yield b)', 'js')).toMatchObject({
      expression: { right: { type: 'ParenthesizedExpression' } },
    })
    expect(parseExpression('await a', 'js')).toMatchObject({
      expression: { type: 'AwaitExpression' },
    })
    expect(parseExpression('super.a', 'js')).toMatchObject({
      expression: { type: 'MemberExpression' },
    })
    expect(parseExpression('await | c', 'js')).toBeNull()
  })

  it('reads import.meta with a regular expression that starts with <!-- in a module', () => {
    let text = '/<!--/.test(import.meta.url)'

    expect(parseExpression(text, 'js')).toMatchObject({
      expression: { type: 'CallExpression' },
      type: 'ParenthesizedExpression',
    })
  })

  it('reads await and yield as the kind of function makes them', () => {
    expect(parseExpression('await | c', 'js', SCRIPT)).toMatchObject({
      expression: { left: { name: 'await' }, operator: '|' },
    })
    expect(
      parseExpression('yield await', 'js', { ...SCRIPT, generator: true }),
    ).toMatchObject({
      expression: { argument: { name: 'await' }, type: 'YieldExpression' },
    })
    expect(
      parseExpression('await yield', 'js', { ...SCRIPT, async: true }),
    ).toMatchObject({
      expression: { argument: { name: 'yield' }, type: 'AwaitExpression' },
    })
    expect(parseExpression('await a', 'js', SCRIPT)).toBeNull()
  })

  it('parses the text in the language it is given', () => {
    expect(parseExpression('<span />', 'ts')).toBeNull()
    expect(parseExpression('<span />', 'tsx')).toMatchObject({
      expression: { type: 'JSXElement' },
    })
    expect(parseExpression('<T>a', 'ts')).toMatchObject({
      expression: { type: 'TSTypeAssertion' },
    })
  })
})
