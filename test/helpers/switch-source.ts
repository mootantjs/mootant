import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { SwitchedFile } from '../../types/adapter/switched-file'
import type { Mutant } from '../../types/mutant/mutant'

import { switchFile } from '../../core/instrument/switch-file'
import { generateMutants } from './generate-mutants'

/**
 * Switches a source of a project with the mutants that mootant makes of it by
 * default, as the core does before it hands the source to an adapter.
 *
 * @param root - Root of the project.
 * @param name - Path of the source from the root.
 * @returns The switched file and its mutants, in canonical order.
 */
export async function switchSource(
  root: string,
  name: string,
): Promise<{ switched: SwitchedFile; mutants: Mutant[] }> {
  let file = path.join(root, name)
  let source = await readFile(file, 'utf8')
  let mutants = generateMutants(source, { file: name })
  return {
    switched: {
      switched: switchFile(
        { file: name, mutants, source },
        { svelte: null, vue: null },
      ),
      original: source,
      file,
    },
    mutants,
  }
}
