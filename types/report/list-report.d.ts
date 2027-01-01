import type { ListReportMutator } from './list-report-mutator'
import type { ListReportSummary } from './list-report-summary'
import type { ListReportSkipped } from './list-report-skipped'
import type { ListReportMutant } from './list-report-mutant'
import type { SinceRevision } from '../git/since-revision'
import type { ListReportFile } from './list-report-file'
import type { Diagnostic } from '../mutant/diagnostic'

/**
 * Result of `mootant list`, shaped for AI agents. `--json --verbose` prints it
 * as is; `--json` prints its slim form (`SlimListReport`).
 */
export interface ListReport {
  /**
   * Plugins of the configuration by their namespaces, each with its version, or
   * null when the plugin does not tell it.
   */
  plugins: Record<string, string | null>

  /**
   * Mutators the preset turned on, in canonical order.
   */
  mutators: ListReportMutator[]

  /**
   * Candidates that were considered and not emitted, in canonical order per
   * file. Present only with `--skipped`; they never change `mutants`.
   */
  skipped?: ListReportSkipped[]

  /**
   * Mutants of every file, in canonical order.
   */
  mutants: ListReportMutant[]

  /**
   * Revision given with `--since` and the merge-base commit the working tree
   * was compared with, or null without `--since`.
   */
  since: SinceRevision | null

  /**
   * Counts of the whole run.
   */
  summary: ListReportSummary

  /**
   * Problems sorted by file, line, column, code and message; problems of the
   * run first.
   */
  diagnostics: Diagnostic[]

  /**
   * Listed files, sorted by path.
   */
  files: ListReportFile[]

  /**
   * Version of mootant that produced the report.
   */
  mootantVersion: string

  /**
   * Hash of the configuration that decides which mutants are generated: the
   * mutators that are on with their options, the versions of their plugins and
   * the preset settings. `mootant list` and `mootant run` give the same one.
   * When it or `mootantVersion` differs between two reports, a new or missing
   * mutant may come from the configuration rather than from the code. A plugin
   * whose version is null in `plugins` may change its mutators under the same
   * hash. The hash equals no other when an option of a plugin cannot be
   * compared, such as a function, and in a report of `mootant run --ui` whose
   * files ran with different configurations.
   */
  configHash: string

  /**
   * Version of this schema. It changes when a field changes meaning or is
   * removed; new fields do not change it.
   */
  schemaVersion: 6

  /**
   * Command that produced the report.
   */
  command: 'list'

  /**
   * Id of the preset used.
   */
  preset: string
}
