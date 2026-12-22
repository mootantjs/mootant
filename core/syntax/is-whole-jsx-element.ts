import type { Node } from 'oxc-parser'

/**
 * Tells whether a text reads as exactly one JSX element or fragment, with
 * nothing around it, not even white space, which JSX children would read as
 * text of their own.
 *
 * @param expression - Expression that the text reads as in parentheses, or null
 *   when it reads as none.
 * @param text - The text as written.
 * @returns Whether the expression is an element or fragment that spans the
 *   whole text.
 */
export function isWholeJsxElement(
  expression: Node | null,
  text: string,
): boolean {
  return (
    (expression?.type === 'JSXElement' || expression?.type === 'JSXFragment') &&
    expression.end - expression.start === text.length
  )
}
