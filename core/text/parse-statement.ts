import type { Function as FunctionNode, Statement } from 'oxc-parser'

import { parseSync } from 'oxc-parser'

import type { TextContext } from '../../types/source/text-context'
import type { ParsedFile } from '../../types/source/parsed-file'

/**
 * Context of a text read for its shape alone: an async generator function of a
 * module, where `await`, `yield` and `import.meta` all parse.
 */
let anyContext: TextContext = {
  sourceType: 'module',
  generator: true,
  async: true,
}

/**
 * Parses a text as the only statement of a function, as the mutant switch
 * writes a replacement: an expression in parentheses or a statement list in
 * braces. The function is async, a generator or neither, in a program of the
 * given source type, so `return`, `await` and `yield` parse as they do where
 * the text stands. The source type is given, never detected: oxc, which takes a
 * text with `import.meta` for a module, reads a regular expression that starts
 * with `<!--` right after a `(` of a detected module as an HTML comment. Only a
 * statement that spans the whole text counts, so a text that closes the
 * function and goes on is not one statement.
 *
 * @param code - Text of the statement, such as an expression in parentheses.
 * @param lang - Language of the program.
 * @param context - Source type of the program and the kind of function; by
 *   default an async generator function of a module.
 * @returns The statement, or null when the text does not parse as one statement
 *   there.
 */
export function parseStatement(
  code: string,
  lang: ParsedFile['lang'],
  context: TextContext = anyContext,
): Statement | null {
  let keyword = context.async ? 'async function' : 'function'
  let prefix = `${keyword}${context.generator ? '*' : ''} read() {`
  let { program, errors } = parseSync(
    `statement.${lang}`,
    `${prefix}${code}}`,
    {
      sourceType: context.sourceType,
      preserveParens: true,
      lang,
    },
  )
  if (errors.length > 0) {
    return null
  }
  let [declaration] = program.body as [FunctionNode]
  let [statement] = declaration.body!.body as [Statement]
  return statement.end === prefix.length + code.length ? statement : null
}
