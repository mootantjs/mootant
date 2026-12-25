import type { ImportDeclarationSpecifier, ImportDeclaration } from 'oxc-parser'

import type { ImportedName } from '../../types/syntax/imported-name'

/**
 * Reads what a name of an import declaration refers to: the module and the
 * exported name, `default` included, or the namespace object of the module. A
 * type-only name is read like any other. A source phase import (`import source
 * x`) reads no export, so its name refers to none.
 *
 * @param declaration - Import declaration that declares the name.
 * @param specifier - Specifier of the name.
 * @returns The module with the exported name or the namespace object, or null
 *   for a source phase import.
 */
export function readImportSpecifier(
  declaration: ImportDeclaration,
  specifier: ImportDeclarationSpecifier,
): ImportedName | null {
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
