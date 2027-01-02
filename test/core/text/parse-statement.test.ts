import { describe, expect, it } from 'vitest'

import { parseStatement } from '../../../core/text/parse-statement'

/**
 * Plain function of a sloppy script, where `await` and `yield` are names.
 */
const SCRIPT = { sourceType: 'script', generator: false, async: false } as const

describe('parseStatement', () => {
  it('parses a statement list in braces in an async generator function of a module by default', () => {
    expect(parseStatement('{return await a; yield b}', 'js')).toMatchObject({
      body: [{ type: 'ReturnStatement' }, { type: 'ExpressionStatement' }],
      type: 'BlockStatement',
    })
    expect(parseStatement('{import.meta.url}', 'js')).not.toBeNull()
  })

  it('reads await and yield as the kind of function makes them', () => {
    expect(parseStatement('{await = 1}', 'js', SCRIPT)).not.toBeNull()
    expect(parseStatement('{await a}', 'js', SCRIPT)).toBeNull()
    expect(
      parseStatement('{return yield await}', 'js', {
        ...SCRIPT,
        generator: true,
      }),
    ).not.toBeNull()
    expect(
      parseStatement('{yield a}', 'ts', {
        sourceType: 'module',
        generator: false,
        async: true,
      }),
    ).toBeNull()
    expect(parseStatement('{import.meta.url}', 'js', SCRIPT)).toBeNull()
  })

  it('leaves the target of a jump to the parse of the whole file', () => {
    expect(parseStatement('{break}', 'ts')).toMatchObject({
      type: 'BlockStatement',
    })
    expect(parseStatement('{continue outer}', 'ts')).not.toBeNull()
  })

  it('parses the text in the language it is given', () => {
    expect(parseStatement('{let a = <b />}', 'ts')).toBeNull()
    expect(parseStatement('{let a = <b />}', 'tsx')).not.toBeNull()
    expect(parseStatement('{let a: number = 1}', 'ts')).not.toBeNull()
  })

  it('keeps no statement of a long text', () => {
    let kept = `{${'a'.repeat(62)}}`
    let long = `{${'a'.repeat(63)}}`

    expect(parseStatement(kept, 'js')).toBe(parseStatement(kept, 'js'))
    expect(parseStatement(long, 'js')).not.toBe(parseStatement(long, 'js'))
    expect(parseStatement(long, 'js')).toStrictEqual(parseStatement(long, 'js'))
  })

  it('drops the kept statements when there are too many', () => {
    let statement = parseStatement('{first}', 'js')

    for (let index = 0; index < 2048; index += 1) {
      parseStatement(`{a${index}}`, 'js')
    }

    expect(parseStatement('{first}', 'js')).not.toBe(statement)
    expect(parseStatement('{first}', 'js')).toStrictEqual(statement)
  })

  it('parses a short text once per language and context', () => {
    let statement = parseStatement('{a()}', 'js')

    expect(parseStatement('{a()}', 'js')).toBe(statement)
    expect(parseStatement('{a()}', 'ts')).not.toBe(statement)
    expect(parseStatement('{a()}', 'js', SCRIPT)).not.toBe(statement)
  })

  it('rejects a text that is not one statement', () => {
    expect(parseStatement('{if (a {}', 'js')).toBeNull()
    expect(parseStatement('{a() // note}', 'js')).toBeNull()
    expect(parseStatement('{} if (a) {}', 'js')).toBeNull()
    expect(parseStatement('{} }\nfunction other() {', 'js')).toBeNull()
  })
})
