import type { ImportedName } from './imported-name'

/**
 * Names that the other script blocks of a Vue or Svelte component share with
 * one of them.
 */
export interface SharedImports {
  /**
   * What every value that they declare at their top level imports, or null for
   * a value declared otherwise.
   */
  values: ReadonlyMap<string, ImportedName | null>

  /**
   * What every type name of their top level imports, type-only imports
   * included, or null for a type or namespace declared otherwise (see
   * `ScopeAnalysis.topLevelTypes`).
   */
  types: ReadonlyMap<string, ImportedName | null>
}
