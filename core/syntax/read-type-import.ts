import type { IdentifierReference, Node } from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { ImportedName } from '../../types/syntax/imported-name'

/**
 * Reads what the import that a type name refers to reads, type-only imports
 * included (see `ScopeAnalysis.typeImports`). A name that its program does not
 * declare is looked up among the type names that the other programs of the file
 * share with it.
 *
 * @param scopes - Scope analysis of the program.
 * @param name - Name of a type, or the root of a dotted name.
 * @param shared - What every type name of the top level of the other programs
 *   imports, or null for a name they declare otherwise; empty when omitted.
 * @returns The module with the exported name or the namespace object, or null
 *   when the node is not a type name that resolves to an import.
 */
export function readTypeImport(
  scopes: ScopeAnalysis,
  name: Node,
  shared: ReadonlyMap<string, ImportedName | null> = new Map(),
): ImportedName | null {
  let imported =
    scopes.unresolvedTypes.has(name) ?
      shared.get((name as IdentifierReference).name)
    : scopes.typeImports.get(name)
  return imported ?? null
}
