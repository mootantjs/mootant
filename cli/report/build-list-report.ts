import type { ListReportSkipped } from '../../types/report/list-report-skipped'
import type { ListReportMutant } from '../../types/report/list-report-mutant'
import type { ListReportFocus } from '../../types/report/list-report-focus'
import type { SkippedMutant } from '../../types/mutant/skipped-mutant'
import type { SkipCategory } from '../../types/mutant/skip-category'
import type { ListResult } from '../../types/report/list-result'
import type { ListReport } from '../../types/report/list-report'
import type { TextEdit } from '../../types/source/text-edit'

import { getSourcePosition } from '../../core/text/get-source-position'
import { compareDiagnostics } from '../../core/compare-diagnostics'
import { getLineStarts } from '../../core/text/get-line-starts'
import { getDiffLines } from '../diff/get-diff-lines'
import { getDiffEdit } from '../diff/get-diff-edit'
import { version } from '../../package.json'

/**
 * Skip categories in the order the summary counts them.
 */
const SKIP_CATEGORIES: readonly SkipCategory[] = [
  'equivalent',
  'noise',
  'timeout',
  'owned',
  'subsumed',
  'duplicate',
  'invalid',
]

/**
 * Turns the result of a list run into the report that every formatter reads:
 * positions, original fragments, the source lines of each mutant before and
 * after it is applied, those of its focus when the focus is the whole change
 * (see `getDiffEdit`), the mutators with their descriptions, counts, sorted
 * diagnostics and the version of mootant. When the run collected skipped
 * candidates, the report lists them with their positions and counts them by
 * category; otherwise it has neither.
 *
 * @param result - Outcome of the list run.
 * @returns Report of the run.
 */
export function buildListReport(result: ListResult): ListReport {
  let counts = new Map<string, number>()
  for (let active of result.mutators) {
    counts.set(active.id, 0)
  }

  let mutants: ListReportMutant[] = []
  let skipped: ListReportSkipped[] = []
  let diagnostics = [...result.diagnostics]
  for (let fileMutants of result.files) {
    diagnostics.push(...fileMutants.diagnostics)
    let { source } = fileMutants
    if (source === null) {
      continue
    }
    let lineStarts = getLineStarts(source)
    for (let mutant of fileMutants.mutants) {
      let startPosition = getSourcePosition(lineStarts, mutant.start)
      let endPosition = getSourcePosition(lineStarts, mutant.end)
      let focus = createFocusEntry(mutant, source, lineStarts)
      let entry = {
        original: source.slice(mutant.start, mutant.end),
        replacement: mutant.replacement,
        endColumn: endPosition.column,
        column: startPosition.column,
        ignoredBy: mutant.ignoredBy,
        endLine: endPosition.line,
        line: startPosition.line,
        mutator: mutant.mutator,
        status: mutant.status,
        reason: mutant.reason,
        scope: mutant.scope,
        start: mutant.start,
        file: mutant.file,
        kind: mutant.kind,
        end: mutant.end,
        id: mutant.id,
      }
      counts.set(mutant.mutator, counts.get(mutant.mutator)! + 1)
      mutants.push({
        ...entry,
        ...getDiffLines(
          source,
          lineStarts,
          getDiffEdit({ ...entry, ...focus }),
        ),
        ...focus,
      })
    }
    for (let candidate of fileMutants.skipped) {
      skipped.push(createSkippedEntry(candidate, source, lineStarts))
    }
  }

  let sortedDiagnostics = diagnostics.toSorted(compareDiagnostics)
  let totalPending = 0
  for (let mutant of mutants) {
    if (mutant.status === 'Pending') {
      totalPending += 1
    }
  }
  let totalErrors = 0
  for (let diagnostic of sortedDiagnostics) {
    if (diagnostic.severity === 'error') {
      totalErrors += 1
    }
  }

  let report: ListReport = {
    summary: {
      totalWarnings: sortedDiagnostics.length - totalErrors,
      totalIgnored: mutants.length - totalPending,
      totalFiles: result.files.length,
      totalMutants: mutants.length,
      totalPending,
      totalErrors,
    },
    mutators: result.mutators.map(active => ({
      description: active.mutator.meta.description,
      url: active.mutator.meta.url ?? null,
      mutants: counts.get(active.id)!,
      id: active.id,
    })),
    files: result.files.map(fileMutants => ({
      mutants: fileMutants.mutants.length,
      parsed: fileMutants.parsed,
      file: fileMutants.file,
    })),
    diagnostics: sortedDiagnostics,
    configHash: result.configHash,
    mootantVersion: version,
    plugins: result.plugins,
    preset: result.preset,
    since: result.since,
    schemaVersion: 6,
    command: 'list',
    mutants,
  }
  if (result.skipped) {
    report.summary.skippedByCategory = countCategories(skipped)
    report.summary.totalSkipped = skipped.length
    report.skipped = skipped
  }
  return report
}

/**
 * Builds the report entry of a skipped candidate.
 *
 * @param candidate - Skipped candidate of a file that was read.
 * @param source - Text of the file as read.
 * @param lineStarts - Line start offsets of the text.
 * @returns The entry with positions and the original fragment.
 */
function createSkippedEntry(
  candidate: SkippedMutant,
  source: string,
  lineStarts: number[],
): ListReportSkipped {
  let { by } = candidate
  let position = getSourcePosition(lineStarts, candidate.start)
  let justifier = by ? getSourcePosition(lineStarts, by.start) : null
  return {
    by:
      by ?
        {
          column: justifier!.column,
          line: justifier!.line,
          mutator: by.mutator,
          id: by.id,
        }
      : null,
    original: source.slice(candidate.start, candidate.end),
    replacement: candidate.replacement,
    heuristic: candidate.heuristic,
    category: candidate.category,
    mutator: candidate.mutator,
    reason: candidate.reason,
    column: position.column,
    start: candidate.start,
    file: candidate.file,
    rule: candidate.rule,
    line: position.line,
    end: candidate.end,
    ...createFocusEntry(candidate, source, lineStarts),
  }
}

/**
 * Builds the report focus of a mutant or skipped candidate, as an object to
 * spread, so an entry without a focus gets no `focus` key.
 *
 * @param entry - Mutant or skipped candidate.
 * @param entry.focus - Edit inside its range, if any.
 * @param source - Text of the file as read.
 * @param lineStarts - Line start offsets of the text.
 * @returns An object with the focus, or an empty object.
 */
function createFocusEntry(
  entry: { focus?: TextEdit },
  source: string,
  lineStarts: number[],
): { focus?: ListReportFocus } {
  let { focus } = entry
  if (!focus) {
    return {}
  }
  let position = getSourcePosition(lineStarts, focus.start)
  return {
    focus: {
      original: source.slice(focus.start, focus.end),
      replacement: focus.text,
      column: position.column,
      line: position.line,
      start: focus.start,
      end: focus.end,
    },
  }
}

/**
 * Counts skipped candidates by category.
 *
 * @param skipped - Skipped candidates of the run.
 * @returns The count of every category, in summary order.
 */
function countCategories(
  skipped: readonly ListReportSkipped[],
): Record<SkipCategory, number> {
  let counts = Object.fromEntries(
    SKIP_CATEGORIES.map(category => [category, 0]),
  ) as Record<SkipCategory, number>
  for (let candidate of skipped) {
    counts[candidate.category] += 1
  }
  return counts
}
