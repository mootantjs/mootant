import { describe, expect, it } from 'vitest'

import type { ParseSettings } from '../../../types/source/parse-settings'

import { getParserOptions } from '../../../core/parser/get-parser-options'
import { parseProgram } from '../../../core/parser/parse-program'

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

/**
 * Settings that parse the whole text of a file with the options of its
 * extension.
 *
 * @param file - Path of the file.
 * @param text - Text of the file.
 * @returns Settings of the parse.
 */
function getSettings(file: string, text: string): ParseSettings {
  return {
    options: getParserOptions(file)!,
    topLevelReturn: false,
    length: text.length,
  }
}

describe('parseProgram', () => {
  it('gives the result of the parser and no errors for a text that parses', () => {
    let text = 'let a: number = 1'
    let { result, errors } = parseProgram(
      'a.ts',
      text,
      getSettings('a.ts', text),
    )

    expect(errors).toStrictEqual([])
    expect(result.program.body).toMatchObject([{ type: 'VariableDeclaration' }])
  })

  it('gives the errors of a text that does not parse', () => {
    let text = 'let a = (1 +'

    expect(
      parseProgram('a.mjs', text, getSettings('a.mjs', text)).errors.map(
        error => error.message,
      ),
    ).toStrictEqual(['Unexpected token'])
  })

  it('parses a JavaScript file without module syntax again as CommonJS', () => {
    let text = 'if (!process.env.CI) return\nmodule.exports = 1'

    expect(
      parseProgram('a.js', text, getSettings('a.js', text)).errors,
    ).toStrictEqual([])
  })

  it('drops only the errors of a return outside functions when the settings accept one', () => {
    let text = 'if (a) return 1\nclass A { static { return } }'

    expect(
      parseProgram('a.astro', text, {
        options: { sourceType: 'module', lang: 'ts' },
        topLevelReturn: true,
        length: text.length,
      }).errors.map(error => error.message),
    ).toStrictEqual([
      "A 'return' statement cannot be used inside a class static block.",
    ])
  })

  it('blanks a hashbang after a byte order mark', () => {
    let text = `${BYTE_ORDER_MARK}#!/usr/bin/env node\nlet a = 1`

    expect(
      parseProgram('a.mjs', text, getSettings('a.mjs', text)).errors,
    ).toStrictEqual([])
  })
})
