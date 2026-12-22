import type { IgnoreSource } from '../mutant/ignore-source'
import type { MutantStatus } from '../mutant/mutant-status'
import type { ListReportFocus } from './list-report-focus'
import type { ListReportDiff } from './list-report-diff'
import type { MutantKind } from '../mutant/mutant-kind'

/**
 * Mutant as an agent needs it, without reading the file, with its source lines
 * before and after it is applied.
 */
export interface ListReportMutant extends ListReportDiff {
  /**
   * Ignore directive comment that excluded the mutant, or null while pending.
   */
  ignoredBy: IgnoreSource | null

  /**
   * Part of the range the change amounts to, present when the mutator names
   * one, on every mutant of kind `element` or `property`, on the removal of an
   * argument and on a change of a JSX attribute, tag or child that Mootant
   * places on the element around it; text reports show its position and texts,
   * the source lines are its own when the replacement amounts to it, ignore
   * directives cover the mutant at its line rather than at `line`, and the id
   * and `--since` go by it.
   */
  focus?: ListReportFocus

  /**
   * Reason of the ignore directive, or null while pending.
   */
  reason: string | null

  /**
   * Dotted names of the declarations around the mutant, or null at the top
   * level.
   */
  scope: string | null

  /**
   * Whether the mutant will be tested.
   */
  status: MutantStatus

  /**
   * Text written in place of `original`.
   */
  replacement: string

  /**
   * 1-based UTF-16 column just past the last replaced character.
   */
  endColumn: number

  /**
   * How the mutant will be switched on, and so how to apply it: wrap the
   * replacement in parentheses for `expression`, and these in braces in place
   * of a quoted JSX attribute value, as in `type={("")}`, or of an element or
   * fragment among JSX children; in braces for `block`; and write it as is for
   * `element` and `property`, which remove an array element or an object member
   * with its comma.
   */
  kind: MutantKind

  /**
   * Source text the mutant replaces.
   */
  original: string

  /**
   * 1-based line of the offset just past the last replaced character.
   */
  endLine: number

  /**
   * Id of the mutator: `name` or `plugin/name`.
   */
  mutator: string

  /**
   * 1-based UTF-16 column of the first replaced character.
   */
  column: number

  /**
   * UTF-16 offset of the first replaced code unit in the file as read.
   */
  start: number

  /**
   * Path relative to the project root, with `/` separators.
   */
  file: string

  /**
   * 1-based line of the first replaced character.
   */
  line: number

  /**
   * UTF-16 offset just past the last replaced code unit.
   */
  end: number

  /**
   * Stable id of the mutant.
   */
  id: string
}
