import type { ParenthesizedExpression } from 'oxc-parser'

import type { TextContext } from '../../types/source/text-context'
import type { ParsedFile } from '../../types/source/parsed-file'

import { parseStatement } from './parse-statement'

/**
 * Parses the text of a single expression, such as the text of a replacement, in
 * parentheses, as the only statement of a function (see `parseStatement`). A
 * text that closes the parentheses and goes on, such as `a) + (b`, is not one
 * expression.
 *
 * @param text - Source text of the expression, without parentheses.
 * @param lang - Language of the expression.
 * @param context - Source type of the program and the kind of function the text
 *   stands in; by default an async generator function of a module, where
 *   `await`, `yield` and `import.meta` all parse.
 * @returns The expression in parentheses, or null when the text does not parse
 *   as one expression there.
 */
export function parseExpression(
  text: string,
  lang: ParsedFile['lang'],
  context?: TextContext,
): ParenthesizedExpression | null {
  let statement = parseStatement(`(${text})`, lang, context)
  return (
      statement?.type === 'ExpressionStatement' &&
        statement.expression.type === 'ParenthesizedExpression'
    ) ?
      statement.expression
    : null
}
