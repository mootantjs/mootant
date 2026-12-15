import type { TemplateCompilers } from '../../types/source/template-compilers'
import type { Mutant } from '../../types/mutant/mutant'

import { getComponentFramework } from '../parser/get-component-framework'
import { checkSwitchedParse } from './check-switched-parse'
import { checkSvelteCompile } from './check-svelte-compile'
import { checkVueCompile } from './check-vue-compile'
import { instrumentFile } from './instrument-file'

/**
 * File to switch with the mutants to host in it.
 */
interface SwitchedInput {
  /**
   * Pending mutants of the file.
   */
  mutants: readonly Mutant[]

  /**
   * Text of the file as read.
   */
  source: string

  /**
   * Path of the file as reports print it, whose extension selects the language.
   */
  file: string
}

/**
 * Builds the switched text of a file (see `instrumentFile`) and checks that the
 * mutants can be hosted in it: the text must parse as the original text does
 * (see `checkSwitchedParse`), and the compiler of a Svelte or Vue component
 * must accept it.
 *
 * @param input - Text, path and pending mutants of the file.
 * @param compilers - Compilers of the project; a compiler that is null does not
 *   check its components.
 * @returns The switched text.
 * @throws Error - When the mutants cannot be hosted, with the message of the
 *   instrumenter, of the parser or of the compiler.
 */
export function switchFile(
  input: SwitchedInput,
  compilers: TemplateCompilers,
): string {
  let { mutants, source, file } = input
  let text = instrumentFile({ compilers, mutants, source, file })
  let component = { original: source, switched: text, file }
  let unparsed = checkSwitchedParse(component)
  if (unparsed !== null) {
    throw new Error(`The switched file does not parse: ${unparsed}`)
  }
  let framework = getComponentFramework(file)
  if (framework === 'svelte' && compilers.svelte) {
    let problem = checkSvelteCompile(compilers.svelte, component)
    if (problem !== null) {
      throw new Error(`Svelte does not compile the switched file: ${problem}`)
    }
  }
  if (framework === 'vue' && compilers.vue) {
    let problem = checkVueCompile(compilers.vue, component)
    if (problem !== null) {
      throw new Error(`Vue does not compile the switched template: ${problem}`)
    }
  }
  return text
}
