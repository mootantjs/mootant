import type { Function as FunctionNode, Statement } from 'oxc-parser'

import { parseSync } from 'oxc-parser'

import type { TextContext } from '../../types/source/text-context'
import type { ParsedFile } from '../../types/source/parsed-file'

/**
 * Longest text whose statement is kept. A longer one hardly ever comes again,
 * while its tree may be large: each removal from a list may parse a copy of the
 * whole list.
 */
const MAX_KEPT_LENGTH = 64

/**
 * Number of kept statements at which all are dropped, so a large project does
 * not fill the memory; the texts that come often are soon kept again.
 */
const MAX_KEPT_STATEMENTS = 2048

/**
 * Statements by the text they were parsed from, with its language and source
 * type; null for a text that is not one statement. Mutators write the same few
 * texts, such as `(true)` or `{}`, all over a project.
 */
let statements = new Map<string, Statement | null>()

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
 * function and goes on is not one statement. Callers share the statement of a
 * short text, which is kept, so they must not change it.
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
  let text = `${keyword}${context.generator ? '*' : ''} read() {${code}}`
  if (code.length > MAX_KEPT_LENGTH) {
    return readStatement(text, lang, context.sourceType)
  }
  let key = `${lang} ${context.sourceType} ${text}`
  let statement = statements.get(key)
  if (statement === undefined) {
    statement = readStatement(text, lang, context.sourceType)
    if (statements.size === MAX_KEPT_STATEMENTS) {
      statements.clear()
    }
    statements.set(key, statement)
  }
  return statement
}

/**
 * Parses a function and reads the only statement of its body (see
 * `parseStatement`).
 *
 * @param text - Text of the function, which ends with the `}` of its body.
 * @param lang - Language of the program.
 * @param sourceType - Source type of the program.
 * @returns The statement, or null when the text does not parse or the first
 *   statement of the body does not span the rest of it.
 */
function readStatement(
  text: string,
  lang: ParsedFile['lang'],
  sourceType: TextContext['sourceType'],
): Statement | null {
  let { program, errors } = parseSync(`statement.${lang}`, text, {
    preserveParens: true,
    sourceType,
    lang,
  })
  if (errors.length > 0) {
    return null
  }
  let [declaration] = program.body as [FunctionNode]
  let [statement] = declaration.body!.body as [Statement]
  return statement.end === text.length - 1 ? statement : null
}
