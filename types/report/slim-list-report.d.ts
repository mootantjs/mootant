import type { ListReportSummary } from './list-report-summary'
import type { ListReportSkipped } from './list-report-skipped'
import type { ListReportMutant } from './list-report-mutant'
import type { SinceRevision } from '../git/since-revision'
import type { ListReportFocus } from './list-report-focus'
import type { Diagnostic } from '../mutant/diagnostic'
import type { ListReport } from './list-report'

/**
 * Mutant of the slim list report: where it is, what it changes and whether it
 * is ignored. Its source lines are those of the full report with a `…` where
 * text was left out: at the start of the first line of both sides when the full
 * report cut it there (`cutStart`), at the end of the last line when it cut it
 * there (`cutEnd`).
 */
export interface SlimListReportMutant extends Pick<
  ListReportMutant,
  'mutator' | 'before' | 'status' | 'after' | 'file' | 'id'
> {
  /**
   * Ignore directive comment that excluded the mutant; left out while pending.
   */
  ignoredBy?: NonNullable<ListReportMutant['ignoredBy']>

  /**
   * Part of the range the change amounts to (see `ListReportFocus`); ignore
   * directives cover the mutant at its line.
   */
  focus?: SlimReportFocus

  /**
   * Reason of the ignore directive; left out when it has none.
   */
  reason?: string

  /**
   * Dotted names of the declarations around the mutant; left out at the top
   * level.
   */
  scope?: string

  /**
   * 1-based UTF-16 column where the change that `before` and `after` show
   * starts: that of the focus when they are the lines of the focus (see
   * `ListReportDiff`), else that of the first replaced character.
   */
  column: number

  /**
   * 1-based line of the first source line of `before` and `after`: that of the
   * focus when they are the lines of the focus, else that of the first replaced
   * character.
   */
  line: number
}

/**
 * Result of `mootant list` as `--json` prints it: the fields of the full report
 * (`ListReport`) an agent needs, without offsets, mutator descriptions, files,
 * the original and replacement texts and fields that are null. Every field but
 * the position of a mutant (see `SlimListReportMutant`) has the meaning it has
 * in the full report, which `--json --verbose` prints.
 */
export interface SlimListReport extends Pick<
  ListReport,
  'mootantVersion' | 'configHash'
> {
  /**
   * Plugins of the configuration by their namespaces, each with its version, or
   * null when the plugin does not tell it; left out without plugins.
   */
  plugins?: Record<string, string | null>

  /**
   * Candidates that were considered and not emitted. Present only with
   * `--skipped`.
   */
  skipped?: SlimListReportSkipped[]

  /**
   * Mutants of every file, in canonical order.
   */
  mutants: SlimListReportMutant[]

  /**
   * Counts of the whole run.
   */
  summary: ListReportSummary

  /**
   * Problems sorted by file, line, column, code and message.
   */
  diagnostics: Diagnostic[]

  /**
   * Revision given with `--since` and its merge base; left out without it.
   */
  since?: SinceRevision

  /**
   * Version of the report shape, the same as of the full report.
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

/**
 * Skipped candidate of the slim list report, without offsets.
 */
export interface SlimListReportSkipped extends Omit<
  ListReportSkipped,
  'focus' | 'start' | 'end' | 'by'
> {
  /**
   * Mutant that justifies the skip; left out when no single mutant does.
   */
  by?: NonNullable<ListReportSkipped['by']>

  /**
   * Part of the range the change amounts to (see `ListReportFocus`).
   */
  focus?: SlimReportFocus
}

/**
 * Part of a mutant's range that the mutant changes, without offsets.
 */
export type SlimReportFocus = Omit<ListReportFocus, 'start' | 'end'>
