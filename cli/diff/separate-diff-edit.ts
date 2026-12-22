import { separateReplacement } from '../../core/text/separate-replacement'

/**
 * Writes the text of the edit that a report shows for a mutant (see
 * `getDiffEdit`) as the mutant reads: with a space where it would merge with
 * the code next to it into a different token, as the parentheses of the mutant
 * switch keep the whole change apart (see `separateReplacement`). Only the ends
 * of the whole change take such a space, so the focus of a change takes one at
 * an end it shares with the change, and inside the change it joins the text
 * next to it as the change writes it, as when a mutant removes the `?` of
 * `/e?mail/` and the pattern reads `/email/`.
 *
 * @param source - Text of the file as read.
 * @param edit - Edit to show, with the whole change when it is a focus.
 * @param edit.replacement - Text written in place of the range of the edit.
 * @param edit.start - UTF-16 offset of the first replaced code unit.
 * @param edit.end - UTF-16 offset just past the last replaced code unit.
 * @param edit.change - The whole change when the edit is its focus: its range
 *   and its text, which is its original text with the text of the edit written
 *   in place of the edit.
 * @returns The text of the edit with the spaces it needs.
 */
export function separateDiffEdit(
  source: string,
  edit: {
    change?: { replacement: string; start: number; end: number }
    replacement: string
    start: number
    end: number
  },
): string {
  let { change } = edit
  if (!change) {
    return separateReplacement(source, edit)
  }
  let text = separateReplacement(source, change)
  let lead = text.startsWith(change.replacement) ? 0 : 1
  let head = edit.start - change.start
  let tail = change.end - edit.end
  return text.slice(
    head === 0 ? 0 : lead + head,
    tail === 0 ? text.length : lead + change.replacement.length - tail,
  )
}
