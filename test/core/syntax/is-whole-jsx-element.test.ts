import { describe, expect, it } from 'vitest'

import { isWholeJsxElement } from '../../../core/syntax/is-whole-jsx-element'
import { parseExpression } from '../../../core/text/parse-expression'

/**
 * Tells whether a text reads as exactly one JSX element or fragment in TSX.
 *
 * @param text - Text to read.
 * @returns Whether it is one element or fragment with nothing around it.
 */
function check(text: string): boolean {
  return isWholeJsxElement(
    parseExpression(text, 'tsx')?.expression ?? null,
    text,
  )
}

describe('isWholeJsxElement', () => {
  it.each(['<a />', '<a>b</a>', '<>b</>', '<A.B c={d}>e</A.B>'])(
    'reads %j as one element or fragment',
    text => {
      expect(check(text)).toBe(true)
    },
  )

  it.each([
    '<a /><b />',
    ' <a />',
    '<a /> ',
    '<a /> /* note */',
    '<a /> + 1',
    'a',
    '<a',
  ])('reads %j as no single element or fragment', text => {
    expect(check(text)).toBe(false)
  })
})
