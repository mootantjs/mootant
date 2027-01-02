import type { TemplateCompilers } from '../../types/source/template-compilers'
import type { ParsedSource } from '../../types/source/parsed-source'

import { parseComponentTemplate } from './parse-component-template'
import { getTemplateLanguage } from './get-template-language'
import { getSourceBlocks } from './get-source-blocks'
import { parseFile } from './parse-file'

/**
 * Parses the original text of a file whose mutants are known, so it parsed
 * before: every script block and, with the compilers of the run, the template
 * of a Svelte or Vue component. The searches for the places that hosts need
 * care in share the result instead of parsing the text each.
 *
 * @param file - Name of the file, whose extension selects the language; every
 *   script block of a component file is parsed.
 * @param source - Text of the file as read.
 * @param compilers - Compilers that read component templates; templates are not
 *   read when omitted.
 * @returns The parsed programs of the file.
 * @throws Error - When a script does not parse.
 */
export function parseSource(
  file: string,
  source: string,
  compilers?: TemplateCompilers,
): ParsedSource {
  let blocks = getSourceBlocks(file, source)
  let scripts = blocks.map(block => {
    let outcome = parseFile(file, block.text, block)
    if (outcome.kind === 'failed') {
      throw new Error(`The original text of ${file} does not parse.`)
    }
    return outcome.parsed
  })
  let template =
    compilers &&
    parseComponentTemplate(compilers, {
      lang: getTemplateLanguage(blocks),
      source,
      file,
    })
  return {
    template: template?.kind === 'parsed' ? template : null,
    scripts,
    file,
  }
}
