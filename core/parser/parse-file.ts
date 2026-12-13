import type { ParseSettings } from '../../types/source/parse-settings'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { Diagnostic } from '../../types/mutant/diagnostic'

import { getSourcePosition } from '../text/get-source-position'
import { getLineStarts } from '../text/get-line-starts'
import { getParserOptions } from './get-parser-options'
import { parseProgram } from './parse-program'

/**
 * Position of a diagnostic, or nulls when the error has no location.
 */
interface DiagnosticPosition {
  /**
   * 1-based UTF-16 column, or null without a location.
   */
  column: number | null

  /**
   * 1-based line, or null without a location.
   */
  line: number | null
}

/**
 * Result of parsing one file: the parsed file, or one parse-error diagnostic
 * per error the parser reported.
 */
type ParseOutcome =
  | { diagnostics: Diagnostic[]; kind: 'failed' }
  | { parsed: ParsedFile; kind: 'parsed' }

/**
 * Parses a JavaScript or TypeScript file and builds the lookup tables the text
 * helpers need. A file with any of the errors that `parseProgram` finds is not
 * mutated, and each error becomes a diagnostic.
 *
 * @param file - Path of the file as reports print it.
 * @param source - Text of the file as read from disk, or of one script block of
 *   a component file with the text around it blanked.
 * @param settings - Parser options, how much of the text to parse and whether a
 *   `return` outside functions is accepted; by default the options of the
 *   extension of the file, which must then be a supported JavaScript or
 *   TypeScript one, and the whole text.
 * @returns The parsed file, or the diagnostics of its parse errors.
 */
export function parseFile(
  file: string,
  source: string,
  settings: ParseSettings = {
    options: getParserOptions(file)!,
    length: source.length,
    topLevelReturn: false,
  },
): ParseOutcome {
  let { options } = settings
  let { result, errors } = parseProgram(file, source, settings)
  let lineStarts = getLineStarts(source)

  if (errors.length > 0) {
    return {
      diagnostics: errors.map(error => {
        let [label] = error.labels
        let position: DiagnosticPosition =
          label ?
            getSourcePosition(lineStarts, label.start)
          : { column: null, line: null }
        return {
          message: error.message,
          code: 'parse-error',
          severity: 'error',
          ...position,
          file,
        }
      }),
      kind: 'failed',
    }
  }

  let { comments, program } = result
  return {
    parsed: {
      language:
        options.lang === 'ts' || options.lang === 'tsx' ?
          'typescript'
        : 'javascript',
      commentEnds: new Map(
        comments.map(comment => [comment.start, comment.end]),
      ),
      sourceType: program.sourceType,
      lang: options.lang!,
      text: source,
      lineStarts,
      comments,
      program,
      file,
    },
    kind: 'parsed',
  }
}
