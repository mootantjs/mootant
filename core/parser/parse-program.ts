import type { ParseResult, OxcError, Program } from 'oxc-parser'

import { parseSync } from 'oxc-parser'

import type { ParseSettings } from '../../types/source/parse-settings'

import { walkTree } from '../tree/walk-tree'

/**
 * Result of the parser for one program, with the errors that count.
 */
interface ParsedProgram {
  /**
   * Result of the parser, whose tree is built when it is first read.
   */
  result: ParseResult

  /**
   * Errors that keep the program from being mutated.
   */
  errors: OxcError[]
}

/**
 * Nodes inside which a `return` is not one of the top level of the program.
 */
let functionTypes = new Set<string>([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'ClassDeclaration',
  'ClassExpression',
])

/**
 * Parses a JavaScript or TypeScript file, or one script block of a component
 * file, and finds the errors that keep it from being mutated: every parse
 * error, fatal or recoverable, because a text with any would not load after
 * instrumentation either. A JavaScript file of ambiguous source type that fails
 * to parse and has no module syntax is parsed again as CommonJS, because Node
 * runs it inside the CommonJS wrapper, where a top-level return is legal; the
 * errors of the first parse are kept when that fails too. The tree is built in
 * JavaScript only when it is first read, or to find a `return` outside
 * functions that the settings accept, so a caller that reads only the errors
 * skips that work.
 *
 * @param file - Path of the file as reports print it.
 * @param source - Text of the file as read from disk, or of one script block of
 *   a component file with the text around it blanked.
 * @param settings - Parser options, how much of the text to parse and whether a
 *   `return` outside functions is accepted.
 * @returns The result of the parser and the errors that count.
 */
export function parseProgram(
  file: string,
  source: string,
  settings: ParseSettings,
): ParsedProgram {
  let { options } = settings
  let text = blankHashbang(source.slice(0, settings.length))
  let result = parseSync(file, text, { ...options, preserveParens: true })
  if (
    result.errors.length > 0 &&
    options.sourceType === 'unambiguous' &&
    options.lang === 'jsx' &&
    !result.module.hasModuleSyntax
  ) {
    let commonjsResult = parseSync(file, text, {
      ...options,
      sourceType: 'commonjs',
      preserveParens: true,
    })
    if (commonjsResult.errors.length === 0) {
      result = commonjsResult
    }
  }
  let errors =
    settings.topLevelReturn ?
      dropTopLevelReturnErrors(result.errors, result.program)
    : result.errors
  return { result, errors }
}

/**
 * Replaces every code unit of a leading hashbang line with a space, so that
 * offsets and lines stay the same. Oxc rejects a hashbang after a byte order
 * mark, and only its JavaScript tree reports the hashbang as a comment.
 *
 * @param source - Text of the file.
 * @returns The text with the hashbang blanked, or the text itself when it has
 *   none.
 */
function blankHashbang(source: string): string {
  let start = source.codePointAt(0) === 0xfe_ff ? 1 : 0
  if (!source.startsWith('#!', start)) {
    return source
  }

  let length = source.slice(start).search(/[\n\r\u{2028}\u{2029}]/u)
  let end = length === -1 ? source.length : start + length
  return source.slice(0, start) + ' '.repeat(end - start) + source.slice(end)
}

/**
 * Drops the errors about `return` statements outside any function.
 *
 * @param errors - Errors of the parser.
 * @param program - Tree the parser built despite them.
 * @returns The other errors.
 */
function dropTopLevelReturnErrors(
  errors: OxcError[],
  program: Program,
): OxcError[] {
  let returns = new Set<number>()
  walkTree(program, node => {
    if (node.type === 'ReturnStatement') {
      returns.add(node.start)
    }
    return !functionTypes.has(node.type)
  })
  return errors.filter(error => !returns.has(error.labels[0]?.start ?? -1))
}
