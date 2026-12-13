import { readFile } from 'node:fs/promises'
import { parseSync } from 'oxc-parser'

import { getParserOptions } from '../parser/get-parser-options'

/**
 * A string literal without substitutions as the specifier of a dynamic import.
 */
const LITERAL_PATTERN = /^(?<quote>["'`])(?<value>[^"$'\\`]*)\k<quote>$/u

/**
 * Reads the module specifiers of a file: those of static imports other than
 * type-only ones, of re-exports, and of dynamic imports, where a specifier that
 * is not a plain string, such as a variable or a template literal with a
 * substitution, reads as null. A file that cannot be read or parsed imports
 * nothing.
 *
 * @param file - Absolute path of the file.
 * @returns Specifiers of the static imports, then of the re-exports, then of
 *   the dynamic imports, in source order within each.
 */
export async function readImportSpecifiers(
  file: string,
): Promise<(string | null)[]> {
  let options = getParserOptions(file)
  let text: string
  try {
    text = options === null ? '' : await readFile(file, 'utf8')
  } catch {
    text = ''
  }
  let { module } = parseSync(file, text, options ?? {})
  return [
    ...module.staticImports
      .filter(
        entry =>
          entry.entries.length === 0 ||
          entry.entries.some(specifier => !specifier.isType),
      )
      .map(entry => entry.moduleRequest.value),
    ...module.staticExports.flatMap(entry =>
      entry.entries.flatMap(specifier =>
        specifier.moduleRequest === null || specifier.isType ?
          []
        : [specifier.moduleRequest.value],
      ),
    ),
    ...module.dynamicImports.map(entry => {
      let literal = LITERAL_PATTERN.exec(
        text.slice(entry.moduleRequest.start, entry.moduleRequest.end),
      )
      return literal === null ? null : literal.groups!['value']!
    }),
  ]
}
