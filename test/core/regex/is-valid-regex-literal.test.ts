import { describe, expect, it } from 'vitest'

import { isValidRegexLiteral } from '../../../core/regex/is-valid-regex-literal'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

describe('isValidRegexLiteral', () => {
  it.each([
    ['a', ''],
    ['', ''],
    [String.raw`\/`, ''],
    ['[/]', ''],
    [String.raw`[\]/]`, ''],
    [String.raw`[[\/]]`, 'v'],
    [String.raw`\p{L}`, 'u'],
  ])('accepts %s with %o', (pattern, flags) => {
    expect(isValidRegexLiteral(pattern, flags)).toBe(true)
  })

  it.each([
    ['a/b', ''],
    ['[a]/', ''],
    ['[[a]/]', 'v'],
    ['a\nb', ''],
    [`a${LINE_SEPARATOR}`, ''],
    ['(', ''],
    [String.raw`\p{Foo}`, 'u'],
    ['a', 'gg'],
  ])('rejects %o with %o', (pattern, flags) => {
    expect(isValidRegexLiteral(pattern, flags)).toBe(false)
  })
})
