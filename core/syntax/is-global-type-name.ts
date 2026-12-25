import type { IdentifierReference } from 'oxc-parser'

import type { AnalyzedProgram } from '../../types/syntax/analyzed-program'

/**
 * Tells whether the name of a type reference surely refers to a type that the
 * file neither declares nor imports, such as the built-in `Promise`: nothing in
 * the program declares it in scope, a type-only import included (see
 * `ScopeAnalysis.unresolvedTypes`), no type parameter of the file has the name,
 * and the program is neither opaque nor shares a scope (see `isGlobalName`),
 * since a namespace or another script block may declare the type where the
 * scope analysis does not look.
 *
 * @param program - Runtime tree, scope analysis and shared scopes of the
 *   program.
 * @param node - Name of a type reference.
 * @returns Whether the name refers to a type from outside the file.
 */
export function isGlobalTypeName(
  program: AnalyzedProgram,
  node: IdentifierReference,
): boolean {
  let { shared, scopes } = program
  return (
    !scopes.opaque &&
    shared.size === 0 &&
    scopes.unresolvedTypes.has(node) &&
    !scopes.typeParameters.has(node.name)
  )
}
