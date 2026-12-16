import type { ListMutantsResult } from '../../types/testing/list-mutants-result'
import type { SkippedMutant } from '../../types/mutant/skipped-mutant'
import type { ListedMutant } from '../../types/testing/listed-mutant'
import type { ListedFocus } from '../../types/testing/listed-focus'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { ListedSkip } from '../../types/testing/listed-skip'
import type { TextEdit } from '../../types/source/text-edit'
import type { PreparedListing } from './prepare-listing'
import type { Mutant } from '../../types/mutant/mutant'

import { separateReplacement } from '../text/separate-replacement'
import { getSourcePosition } from '../text/get-source-position'
import { compareDiagnostics } from '../compare-diagnostics'
import { getLineStarts } from '../text/get-line-starts'

/**
 * Builds the result of a listing from the mutants of its snippet: ids,
 * positions and source texts in place of offsets, the whole mutated snippet of
 * every mutant, with a space where the replacement would run into the code next
 * to it (see `separateReplacement`), pending and ignored mutants apart, the
 * skipped candidates only when they were listed, and the warnings without a
 * file, sorted as reports sort them.
 *
 * @param listing - Mutants, skipped candidates and warnings of the snippet.
 * @param prepared - Text of the snippet and whether skipped candidates were
 *   listed.
 * @returns Pending and ignored mutants, warnings and, when they were listed,
 *   skipped candidates, by position and text.
 */
export function createListingResult(
  listing: Pick<FileMutants, 'diagnostics' | 'skipped' | 'mutants'>,
  prepared: Pick<PreparedListing, 'skipped' | 'code'>,
): ListMutantsResult {
  let { code } = prepared
  let lineStarts = getLineStarts(code)

  /**
   * Builds the entry of a mutant.
   *
   * @param mutant - Mutant of the snippet.
   * @returns The entry with its id, position, texts and mutated snippet.
   */
  function createMutantEntry(mutant: Mutant): ListedMutant {
    let { replacement, start, end } = mutant
    let separated = separateReplacement(code, { replacement, start, end })
    return {
      code: `${code.slice(0, start)}${separated}${code.slice(end)}`,
      ...getSourcePosition(lineStarts, start),
      original: code.slice(start, end),
      mutator: mutant.mutator,
      id: mutant.id,
      replacement,
      ...createFocusEntry(mutant),
    }
  }

  /**
   * Builds the entry of a skipped candidate.
   *
   * @param candidate - Skipped candidate of the snippet.
   * @returns The entry with its position, texts and justifying mutant.
   */
  function createSkippedEntry(candidate: SkippedMutant): ListedSkip {
    let { by } = candidate
    return {
      by:
        by ?
          {
            ...getSourcePosition(lineStarts, by.start),
            mutator: by.mutator,
            id: by.id,
          }
        : null,
      ...getSourcePosition(lineStarts, candidate.start),
      original: code.slice(candidate.start, candidate.end),
      replacement: candidate.replacement,
      heuristic: candidate.heuristic,
      category: candidate.category,
      mutator: candidate.mutator,
      reason: candidate.reason,
      rule: candidate.rule,
      ...createFocusEntry(candidate),
    }
  }

  /**
   * Builds the focus of a mutant or skipped candidate, as an object to spread,
   * so an entry without a focus gets no `focus` key.
   *
   * @param entry - Mutant or skipped candidate.
   * @param entry.focus - Edit inside its range, if any.
   * @returns An object with the focus, or an empty object.
   */
  function createFocusEntry(entry: { focus?: TextEdit }): {
    focus?: ListedFocus
  } {
    let { focus } = entry
    if (!focus) {
      return {}
    }
    return {
      focus: {
        ...getSourcePosition(lineStarts, focus.start),
        original: code.slice(focus.start, focus.end),
        replacement: focus.text,
      },
    }
  }

  let result: ListMutantsResult = {
    diagnostics: listing.diagnostics
      .toSorted(compareDiagnostics)
      .map(({ code: kind, severity, message, column, line }) => ({
        code: kind,
        severity,
        message,
        column,
        line,
      })),
    ignored: listing.mutants
      .filter(mutant => mutant.status === 'Ignored')
      .map(mutant => ({
        ...createMutantEntry(mutant),
        reason: mutant.reason!,
      })),
    mutants: listing.mutants
      .filter(mutant => mutant.status === 'Pending')
      .map(createMutantEntry),
  }
  if (prepared.skipped) {
    result.skipped = listing.skipped.map(createSkippedEntry)
  }
  return result
}
