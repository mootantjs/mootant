import type { ListedIgnoredMutant } from './listed-ignored-mutant'
import type { ListedDiagnostic } from './listed-diagnostic'
import type { ListedMutant } from './listed-mutant'
import type { ListedSkip } from './listed-skip'

/**
 * Mutants of a snippet, as `mootant list` lists a file, without what only the
 * report of a project needs: offsets, display lines and the mutators of the
 * run. Entries are in canonical order: by start, the outer of two ranges that
 * start together first, then by the rank of the mutator, then in the order the
 * mutator returned them. The keys change only in a major version, so a test may
 * compare a whole result. Texts that mootant writes, such as the reason of a
 * skip, the message of a diagnostic and the parentheses around a replacement,
 * may change in any release.
 */
export interface ListMutantsResult {
  /**
   * Warnings about the snippet, such as an ignore comment that names an unknown
   * mutator or, with the `templates` setting on, a template that is not mutated
   * because it does not parse or its compiler cannot be loaded, sorted by
   * position, code and message. An error rejects the listing instead.
   */
  diagnostics: ListedDiagnostic[]

  /**
   * Mutants that an ignore comment excludes.
   */
  ignored: ListedIgnoredMutant[]

  /**
   * Mutants that `mootant run` tests.
   */
  mutants: ListedMutant[]

  /**
   * Candidates that were considered and not emitted; present only with the
   * `skipped` option.
   */
  skipped?: ListedSkip[]
}
