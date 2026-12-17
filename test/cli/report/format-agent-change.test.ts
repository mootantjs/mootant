import { describe, expect, it } from 'vitest'

import { formatAgentChange } from '../../../cli/report/format-agent-change'

/**
 * The line separator, U+2028, which ends a line of JavaScript.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * The paragraph separator, U+2029, which ends a line of JavaScript.
 */
const PARAGRAPH_SEPARATOR = '\u{2029}'

describe('formatAgentChange', () => {
  it('joins the sides with an arrow', () => {
    expect(
      formatAgentChange({
        replacement: 'size <= limit',
        original: 'size < limit',
      }),
    ).toBe('size < limit → size <= limit')
  })

  it('marks a side without text and each line break', () => {
    expect(
      formatAgentChange({
        original: 'notify(\n  total,\r\n)',
        replacement: '',
      }),
    ).toBe('notify(⏎  total,⏎) → ∅')
    expect(
      formatAgentChange({ original: 'f(a,\r    b)', replacement: 'f(a)' }),
    ).toBe('f(a,⏎    b) → f(a)')
    for (let separator of [LINE_SEPARATOR, PARAGRAPH_SEPARATOR]) {
      expect(
        formatAgentChange({
          original: `\`a${separator}  b\``,
          replacement: '``',
        }),
      ).toBe('`a⏎  b` → ``')
    }
    expect(formatAgentChange({ replacement: 'x', original: '' })).toBe('∅ → x')
  })

  it('keeps the whitespace of the sides, marking spaces at their ends', () => {
    expect(
      formatAgentChange({ replacement: "'a b'", original: "'a  b'" }),
    ).toBe("'a  b' → 'a b'")
    expect(formatAgentChange({ replacement: '', original: ' ' })).toBe('␣ → ∅')
    expect(formatAgentChange({ replacement: ' x  ', original: 'x\t' })).toBe(
      'x\t → ␣x␣␣',
    )
    expect(
      formatAgentChange({ replacement: '`a\nb`', original: '`a\n  b`' }),
    ).toBe('`a⏎  b` → `a⏎b`')
  })

  it('reads a long run of spaces inside a side once', () => {
    let original = `a${' '.repeat(500_000)}b`

    expect(formatAgentChange({ replacement: 'ab', original })).toBe(
      `a${' '.repeat(58)}… → ab`,
    )
  })

  it('shows the first character that differs in a long word', () => {
    let digits = '1234567890'.repeat(7)

    expect(
      formatAgentChange({
        replacement: `${digits.slice(0, -1)}1n`,
        original: `${digits}n`,
      }),
    ).toBe('…12345678901234567890n → …12345678901234567891n')
  })

  it('keeps what changed in view when the sides are long', () => {
    let pattern = String.raw`/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$|^[0-9]{3}-[0-9]{4}$|^admin$/`

    expect(
      formatAgentChange({
        replacement: pattern.replace('[a-z0-9.-]+', '[^a-z0-9.-]+'),
        original: pattern,
      }),
    ).toBe(
      '/^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,… → /^[a-z0-9._%+-]+@[^a-z0-9.-]+\\.[a-z]{2,…',
    )
  })
})
