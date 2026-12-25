import { readFileSync, closeSync, openSync, readSync, statSync } from 'node:fs'

import type { SourceMarks } from './types/source-marks'

import { getParserOptions } from '../../core/parser/get-parser-options'
import { hasCompileTimeReads } from './has-compile-time-reads'
import { parseProgram } from '../../core/parser/parse-program'

/**
 * Files that hold data for Bun, unless the project's config, a plugin, a flag
 * or the import has it take them for code, which nothing tells. A file with any
 * other extension, or without one, may be code all the same, also in a language
 * that only a plugin of the project knows.
 */
const DATA = /\.(?:css|json[5c]?|node|toml|txt|wasm|ya?ml)$/u

/**
 * Bytes of a file among which a zero byte shows that it holds no text, so that
 * the rest of an addon or a picture is not read.
 */
const HEAD_SIZE = 8000

/**
 * What code names the object `Bun` by: the global name, or the module.
 */
const BUN = /\bBun\b|(?<quote>["'`])bun\k<quote>/u

/**
 * What may read variables of that object: the word `env`, but as a member of
 * `process` or `import.meta`, and the clients of databases and stores, which
 * find their address and keys in variables.
 */
const VARIABLES =
  /\b(?:RedisClient|S3Client|SQL|postgres|redis|s3|sql)\b|(?<!\b(?:process|import\.meta)\s*\??\.\s*)\benv\b/u

/**
 * Looks in the text of a module for inputs that nothing sees as the tests run:
 * files that Bun reads as it compiles the module (`hasCompileTimeReads`), and
 * variables that code may read through the object `Bun`. One module may hand
 * that object to another, so each tells of its part. Comments and texts count
 * as code there, which makes a verdict depend on more variables at worst. A
 * file whose name says that it holds data hides something only when it holds
 * code. An HTML page counts as one that hides its files, since Bun bundles the
 * scripts it names.
 *
 * @param file - Absolute path of the module.
 * @param known - What the modules checked so far hide, by path; filled here.
 * @returns What it hides: nothing for a file that holds data or bytes, or that
 *   cannot be read, such as a module that a plugin made up.
 */
export function checkSourceText(
  file: string,
  known: Map<string, SourceMarks>,
): SourceMarks {
  let marks = known.get(file)
  if (marks === undefined) {
    let text = readText(file)
    marks = {
      files: file.endsWith('.html') || hasCompileTimeReads(file, text),
      variables: VARIABLES.test(text),
      bun: BUN.test(text),
    }
    if (
      DATA.test(file) &&
      Object.values(marks).includes(true) &&
      !isCode(file, text)
    ) {
      marks = { variables: false, files: false, bun: false }
    }
    known.set(file, marks)
  }
  return marks
}

/**
 * Tells whether a text is JavaScript or TypeScript, with elements or without.
 * JSON is not, though a list in it parses as either: it would do nothing.
 *
 * @param file - Absolute path of the module.
 * @param text - What it holds.
 * @returns Whether it parses as either.
 */
function isCode(file: string, text: string): boolean {
  try {
    JSON.parse(text)
    return false
  } catch {
    return (['ts', 'tsx'] as const).some(lang => {
      let { errors } = parseProgram(file, text, {
        options: { sourceType: 'unambiguous', lang },
        topLevelReturn: false,
        length: text.length,
      })
      return errors.length === 0
    })
  }
}

/**
 * Tells whether a path is a file that has no zero byte at its start.
 *
 * @param file - Absolute path.
 * @returns Whether it may hold text; false for a device, which may never end.
 */
function startsWithText(file: string): boolean {
  if (!statSync(file).isFile()) {
    return false
  }
  let descriptor = openSync(file, 'r')
  try {
    let head = Buffer.alloc(HEAD_SIZE)
    let size = readSync(descriptor, head)
    return !head.subarray(0, size).includes(0)
  } finally {
    closeSync(descriptor)
  }
}

/**
 * Reads the text of a module. Of a file that is no source by its extension it
 * looks at the kind and the start first, since a zero byte there shows that it
 * holds no text; a source may well have one in a string.
 *
 * @param file - Absolute path of the module.
 * @returns The text, empty for a file that holds bytes, for what is no file,
 *   and for what cannot be read.
 */
function readText(file: string): string {
  try {
    return getParserOptions(file) !== null || startsWithText(file) ?
        readFileSync(file, 'utf8')
      : ''
  } catch {
    return ''
  }
}
