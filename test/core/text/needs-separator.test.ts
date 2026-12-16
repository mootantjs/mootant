import { describe, expect, it } from 'vitest'

import { needsSeparator } from '../../../core/text/needs-separator'

/**
 * The mathematical script capital X, U+1D4B3, a letter of identifiers outside
 * the Basic Multilingual Plane.
 */
const SCRIPT_CAPITAL_X = '\u{1D4B3}'

/**
 * The letter é, U+00E9, a letter of identifiers outside ASCII.
 */
const E_WITH_ACUTE = '\u{E9}'

/**
 * The zero width non-joiner, U+200C, which may go on an identifier but not
 * start one.
 */
const ZERO_WIDTH_NON_JOINER = '\u{200C}'

/**
 * The high surrogate of the script capital X, U+D835, when it stands alone.
 */
const HIGH_SURROGATE = '\u{D835}'

describe('needsSeparator', () => {
  it.each([
    ['+', '+b'],
    ['-', '-b'],
    ['a-', '--b'],
    ['/', '/x/'],
    ['/', '*b'],
    ['a<', '!--b'],
    ['a', 'in'],
    ['in', 'b'],
    ['$', 'a'],
    ['a', '_b'],
    [SCRIPT_CAPITAL_X, 'in'],
    ['a', SCRIPT_CAPITAL_X],
    [`a${SCRIPT_CAPITAL_X}`, 'b'],
    ['in', E_WITH_ACUTE],
    ['a', `${ZERO_WIDTH_NON_JOINER}b`],
    ['1', '.x'],
    ['a + 1_000', '.x'],
    ['[...1', '.x'],
    ['f(...1_000', '.x'],
    ['(10', '.x'],
    ['a<', '<number>b'],
    ['a', String.raw`\u0078`],
    ['in', String.raw`\u{78}`],
  ])('separates %j from %j', (before, after) => {
    expect(needsSeparator(before, after)).toBe(true)
  })

  it.each([
    ['', '+b'],
    ['+', ''],
    ['', ''],
    ['+', '-b'],
    ['-', '+b'],
    ['*', '*b'],
    ['/', '=b'],
    ['a<', '!-b'],
    ['a<', '!b'],
    ['a<=', '!--b'],
    ['a', '(b)'],
    [')', 'in'],
    ['a', ' in'],
    ['1', '?.x'],
    ['a', '.x'],
    ['1 ', '.x'],
    ['.', '1'],
    ['0x1F', '.toString()'],
    ['0x10', '.toString()'],
    ['a1', '.slice(1)'],
    ['a_1', '.x'],
    ['_1', '.x'],
    [`${SCRIPT_CAPITAL_X}1`, '.x'],
    ['1.5', '.toFixed()'],
    ['.5', '.x'],
    ['[....5', '.x'],
    ['1e5', '.x'],
    [SCRIPT_CAPITAL_X, '+'],
    [`a${HIGH_SURROGATE}`, 'in'],
    ['<', '(b)'],
    ['a as T<b>', '>c'],
  ])('does not separate %j from %j', (before, after) => {
    expect(needsSeparator(before, after)).toBe(false)
  })
})
