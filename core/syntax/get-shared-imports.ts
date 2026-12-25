import type { BindingIdentifier, Program } from 'oxc-parser'

import type { SharedImports } from '../../types/syntax/shared-imports'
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
 * name declared otherwise or by two blocks that disagree on it. Values and
 * types are listed apart: a type-only import declares a type but no value. A
 * JavaScript or TypeScript file shares no names, and neither does an Astro
 * component, whose frontmatter and client scripts are separate modules. The
 * template of a component is not a script block.
 *
 * @param file - Path of the file, whose extension tells the framework.
 * @param scripts - Script blocks of the file that parsed, with their scopes.
 * @returns The names shared with every script block, by its program; no entry
 *   for a file that is not a Vue or Svelte component.
 */
export function getSharedImports(
  file: string,
  scripts: readonly ScriptProgram[],
): ReadonlyMap<Program, SharedImports> {
  let shared = new Map<Program, SharedImports>()
  let framework = getComponentFramework(file)
  if (framework !== 'svelte' && framework !== 'vue') {
    return shared
  }
  let values = scripts.map(readTopLevelImports)
  let types = scripts.map(script => script.scopes.topLevelTypes)
  for (let [index, { program }] of scripts.entries()) {
    shared.set(program, {
      values: mergeNames(values.toSpliced(index, 1)),
      types: mergeNames(types.toSpliced(index, 1)),
    })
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
 * Merges the names that several script blocks declare.
 *
 * @param declared - What the names of every script block import, or null for a
 *   name declared otherwise.
 * @returns What each name imports, or null for a name that a block declares
 *   otherwise or two blocks disagree on.
 */
function mergeNames(
  declared: readonly ReadonlyMap<string, ImportedName | null>[],
): Map<string, ImportedName | null> {
  let names = new Map<string, ImportedName | null>()
  for (let imports of declared) {
    for (let [name, imported] of imports) {
      let known = names.get(name)
      names.set(
        name,
        known === undefined || isSameImport(known, imported) ? imported : null,
      )
    }
  }
  return names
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
