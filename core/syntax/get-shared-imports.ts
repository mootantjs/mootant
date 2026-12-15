import type { BindingIdentifier, Program } from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { ImportedName } from '../../types/syntax/imported-name'

import { getComponentFramework } from '../parser/get-component-framework'
import { readImport } from './read-import'

/**
 * Script block of a component with its scope analysis.
 */
interface ScriptProgram {
  /**
   * Scope analysis of the program.
   */
  scopes: ScopeAnalysis

  /**
   * Program of the script block.
   */
  program: Program
}

/**
 * Finds, for every script block of a Vue or Svelte component, the names that
 * the other script blocks declare at their top level, which the compiler of
 * either framework puts in one module: what each name imports, or null for a
 * name declared otherwise or by two blocks that disagree on it. Type-only
 * imports declare no value, so they are not listed. A JavaScript or TypeScript
 * file shares no names, and neither does an Astro component, whose frontmatter
 * and client scripts are separate modules. The template of a component is not a
 * script block.
 *
 * @param file - Path of the file, whose extension tells the framework.
 * @param scripts - Script blocks of the file that parsed, with their scopes.
 * @returns The names shared with every script block, by its program; no entry
 *   for a file that is not a Vue or Svelte component.
 */
export function getSharedImports(
  file: string,
  scripts: readonly ScriptProgram[],
): ReadonlyMap<Program, ReadonlyMap<string, ImportedName | null>> {
  let shared = new Map<Program, ReadonlyMap<string, ImportedName | null>>()
  let framework = getComponentFramework(file)
  if (framework !== 'svelte' && framework !== 'vue') {
    return shared
  }
  let declared = scripts.map(readTopLevelImports)
  for (let [index, { program }] of scripts.entries()) {
    let names = new Map<string, ImportedName | null>()
    for (let [other, imports] of declared.entries()) {
      if (other === index) {
        continue
      }
      for (let [name, imported] of imports) {
        let known = names.get(name)
        names.set(
          name,
          known === undefined || isSameImport(known, imported) ?
            imported
          : null,
        )
      }
    }
    shared.set(program, names)
  }
  return shared
}

/**
 * Reads what every name declared at the top level of a script block imports.
 *
 * @param script - Script block with its scopes.
 * @returns What each top-level name imports, or null for a name declared
 *   otherwise.
 */
function readTopLevelImports(
  script: ScriptProgram,
): Map<string, ImportedName | null> {
  let { program, scopes } = script
  let imports = new Map<string, ImportedName | null>()
  let bindings = new Set(scopes.bindings.values())
  for (let binding of bindings) {
    if (binding.scope === program) {
      imports.set(
        (binding.identifier as BindingIdentifier).name,
        readImport(scopes, binding.identifier),
      )
    }
  }
  return imports
}

/**
 * Tells whether two declarations of one name import the same export or the
 * namespace object of the same module, or are both not imports.
 *
 * @param left - What the first declaration imports, or null.
 * @param right - What the second declaration imports, or null.
 * @returns True when both name the same module, kind and export, or both are
 *   null.
 */
function isSameImport(
  left: ImportedName | null,
  right: ImportedName | null,
): boolean {
  return (
    left?.source === right?.source &&
    left?.kind === right?.kind &&
    left?.name === right?.name
  )
}
