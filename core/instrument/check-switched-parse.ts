import type { SwitchedFile } from '../../types/adapter/switched-file'

import { getSourceBlocks } from '../parser/get-source-blocks'
import { parseProgram } from '../parser/parse-program'

/**
 * Checks that the switched text of a file parses as its original text does:
 * each of its programs (see `getSourceBlocks`), with the parser options of its
 * extension or script block and with the checks of the parser that need the
 * whole file, such as the target of a `break`. A mutant whose text parses alone
 * but not where it stands then fails no test file that loads the file. An error
 * the original text has too, such as that of a script block that does not parse
 * and so has no mutants, is left to it. Only the errors of the parser are read,
 * so no tree is built. The template of a component is left to the compiler of
 * its framework.
 *
 * @param component - Path of the file, whose extension selects the language,
 *   its text as read and its switched text.
 * @returns Message of the first error that the original text does not have, or
 *   null when there is none.
 */
export function checkSwitchedParse(component: SwitchedFile): string | null {
  let errors = readErrors(component.file, component.switched)
  if (errors.length === 0) {
    return null
  }
  let known = new Set(readErrors(component.file, component.original))
  return errors.find(message => !known.has(message)) ?? null
}

/**
 * Reads the messages of the errors the parser finds in every program of a text,
 * the checks that need the whole file included.
 *
 * @param file - Path of the file, whose extension selects the language.
 * @param text - Text of the file.
 * @returns Messages of the errors, program by program.
 */
function readErrors(file: string, text: string): string[] {
  return getSourceBlocks(file, text).flatMap(block =>
    parseProgram(file, block.text, {
      ...block,
      options: { ...block.options, showSemanticErrors: true },
    }).errors.map(error => error.message),
  )
}
