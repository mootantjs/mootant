import type {
  IdentifierReference,
  ImportDeclaration,
  Program,
  Node,
} from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { ImportedName } from '../../types/syntax/imported-name'

/**
 * Reads what a name declared by a value import refers to: the module and the
 * exported name, `default` included, or the namespace object of the module. A
 * source phase import (`import source x`) reads no export, so it refers to
 * none. A name that its program does not declare is looked up among the names
 * that the other programs of the file share with it. A name that TypeScript may
 * resolve to a member of a namespace or enum around it, or to an ambient
 * namespace, refers to none either (see `ScopeAnalysis.ambiguous`). Code that
 * is not strict may hide names in more ways (see `ScopeAnalysis.opaque`), but
 * it has no imports: a program with one is a module, and so is every script
 * block of a component.
 *
 * @param scopes - Scope analysis of the program.
 * @param identifier - Identifier that refers to the name or declares it.
 * @param shared - What every name that the other programs declare at their top
 *   level imports, or null for a name they declare otherwise; empty when
 *   omitted.
 * @returns The module with the exported name or the namespace object, or null
 *   when the identifier does not resolve to a value import.
 */
export function readImport(
  scopes: ScopeAnalysis,
  identifier: Node,
  shared: ReadonlyMap<string, ImportedName | null> = new Map(),
): ImportedName | null {
  if (scopes.ambiguous.has(identifier)) {
    return null
  }
  let binding = scopes.bindings.get(identifier)
  if (binding === undefined) {
    return scopes.unresolved.has(identifier) ?
        (shared.get((identifier as IdentifierReference).name) ?? null)
      : null
  }
  if (binding.kind !== 'import') {
    return null
  }
  let specifier = binding.declaration
  /**
   * `import x = N.y` reads no export of a module, and may sit in any scope,
   * even in a function body, whose node holds no statement list.
   */
  if (specifier.type === 'TSImportEqualsDeclaration') {
    return null
  }
  /**
   * An import declaration sits in the Program, the scope of its names.
   */
  let { body } = binding.scope as Program
  let declaration = body.find(
    (statement): statement is ImportDeclaration =>
      statement.type === 'ImportDeclaration' &&
      (statement.specifiers as Node[]).includes(specifier),
  )!
  if (declaration.phase === 'source') {
    return null
  }
  let source = declaration.source.value
  if (specifier.type === 'ImportNamespaceSpecifier') {
    return { kind: 'namespace', name: null, source }
  }
  let name = 'default'
  if (specifier.type === 'ImportSpecifier') {
    let { imported } = specifier
    name = imported.type === 'Identifier' ? imported.name : imported.value
  }
  return { kind: 'named', source, name }
}
