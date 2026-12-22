import { describe, expect, it } from 'vitest'

import { separateDiffEdit } from '../../../cli/diff/separate-diff-edit'

/**
 * Separates the text of a focus of a change, where the change is the first
 * occurrence of its text and the focus the first occurrence of its own inside
 * it.
 *
 * @param edit - File, change and focus, with the text of the focus.
 * @param edit.source - Text of the file.
 * @param edit.change - Text of the whole change.
 * @param edit.focus - Text of the focus, inside the change.
 * @param edit.text - Text written in place of the focus.
 * @returns The text of the focus with the spaces it needs.
 */
function separateFocus(edit: {
  source: string
  change: string
  focus: string
  text: string
}): string {
  let { source, change, focus, text } = edit
  let start = source.indexOf(change)
  let end = start + change.length
  let focusStart = source.indexOf(focus, start)
  let focusEnd = focusStart + focus.length
  return separateDiffEdit(source, {
    change: {
      replacement: `${source.slice(start, focusStart)}${text}${source.slice(focusEnd, end)}`,
      start,
      end,
    },
    replacement: text,
    start: focusStart,
    end: focusEnd,
  })
}

describe('separateDiffEdit', () => {
  it('puts a space where the text of a change would merge with the code next to it', () => {
    expect(
      separateDiffEdit('return!flag', {
        replacement: 'true',
        start: 6,
        end: 11,
      }),
    ).toBe(' true')
  })

  it.each([
    {
      name: 'joins a removal inside the change to the text around it',
      source: 'let re = /e?mail/u',
      change: '/e?mail/u',
      expected: '',
      focus: '?',
      text: '',
    },
    {
      name: 'joins a text inside the change to the text around it',
      source: 'let re = /ab+c/u',
      change: '/ab+c/u',
      expected: 'b',
      focus: 'b+',
      text: 'b',
    },
    {
      name: 'puts a space where a focus at the start of the change meets the code before it',
      source: 'return!flag',
      change: '!flag',
      expected: ' ',
      focus: '!',
      text: '',
    },
    {
      name: 'puts a space where a focus at the end of the change meets the code after it',
      source: 'x = f(a)in b',
      change: 'f(a)',
      expected: ' ',
      focus: '(a)',
      text: '',
    },
    {
      name: 'puts both spaces of a change around a focus that spans it',
      source: 'typeof(a)in b',
      expected: ' a ',
      change: '(a)',
      focus: '(a)',
      text: 'a',
    },
    {
      name: 'leaves the space before the change out of a focus inside it',
      source: 'f<<T>(x: T) => T>(g)',
      change: '<T>(x: T) => T',
      expected: 'x: U',
      focus: 'x: T',
      text: 'x: U',
    },
  ])('$name', ({ expected, ...edit }) => {
    expect(separateFocus(edit)).toBe(expected)
  })
})
