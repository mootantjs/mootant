import type { SourceRange } from '../../types/source/source-range'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TextEdit } from '../../types/source/text-edit'

import { needsSeparator } from './needs-separator'

/**
 * Builds the text of a range of a file, such as a node, with edits applied.
 * Edits are applied in the order of their start offsets, and a space is
 * inserted at every junction where the edited text would merge with the text
 * next to it into a different token: `1?.x` with `?.` replaced by `.` gives `1
 * .x`.
 *
 * @param parsed - File the range belongs to.
 * @param range - Node or other range whose text is edited.
 * @param edits - Replacements of ranges inside the range; they must not
 *   overlap.
 * @returns Text of the range with every edit applied.
 * @throws RangeError - When an edit lies outside the range, ends before it
 *   starts or overlaps another edit.
 */
export function editText(
  parsed: ParsedFile,
  range: SourceRange,
  edits: readonly TextEdit[],
): string {
  let { text } = parsed
  let result = ''
  let cursor = range.start
  let sorted = edits.toSorted((left, right) => left.start - right.start)
  for (let edit of sorted) {
    if (edit.start < cursor || edit.start > edit.end || edit.end > range.end) {
      throw new RangeError(
        'Edits must lie inside the node and must not overlap.',
      )
    }

    result += text.slice(cursor, edit.start)
    let following = text.slice(edit.end, range.end)
    let inserted = edit.text
    if (needsSeparator(result, inserted || following)) {
      inserted = ` ${inserted}`
    }
    if (needsSeparator(inserted, following)) {
      inserted = `${inserted} `
    }
    result += inserted
    cursor = edit.end
  }
  return result + text.slice(cursor, range.end)
}
