import type { Diagnostic } from '../mutant/diagnostic'

/**
 * Problem found while listing a snippet.
 */
export interface ListedDiagnostic {
  /**
   * Severity of the problem: `warning`, because an error rejects the listing.
   */
  severity: Diagnostic['severity']

  /**
   * Machine-readable kind of the problem, such as `unknown-mutator` for an
   * ignore comment that names a mutator that is not registered, or
   * `template-skipped` for a template that does not parse or whose compiler
   * cannot be loaded.
   */
  code: Diagnostic['code']

  /**
   * 1-based UTF-16 column, or null when the problem has no position.
   */
  column: number | null

  /**
   * 1-based line, or null when the problem has no position.
   */
  line: number | null

  /**
   * One or more complete sentences that name the problem.
   */
  message: string
}
