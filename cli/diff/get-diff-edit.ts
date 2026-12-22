/**
 * Range of a change with the text written in its place.
 */
interface ReplacedRange {
  /**
   * Text written in place of the range.
   */
  replacement: string

  /**
   * UTF-16 offset of the first replaced code unit in the file as read.
   */
  start: number

  /**
   * UTF-16 offset just past the last replaced code unit.
   */
  end: number
}

/**
 * Picks the edit whose source lines a report shows for a mutant (see
 * `getDiffLines`): its focus when the replacement of the mutant is its original
 * text with the replacement of the focus written in place of the focus, so the
 * lines of a change of one attribute that Mootant places on a large JSX element
 * are those of the attribute, and the mutant itself otherwise, such as the
 * removal of an array element, whose focus leaves out the comma removed with
 * it. Either way the first line of the edit is the first line shown. The focus
 * comes with the mutant as its `change`, since the text of a focus takes a
 * space only at an end of the whole change (see `separateDiffEdit`).
 *
 * @param mutant - Mutant with its range, both texts and its focus, if any.
 * @returns A copy of the focus with the mutant as its `change`, or the mutant.
 */
export function getDiffEdit<
  Entry extends { focus?: ReplacedRange; original: string } & ReplacedRange,
>(mutant: Entry): (NonNullable<Entry['focus']> & { change: Entry }) | Entry {
  let { original, focus, start } = mutant
  if (
    focus &&
    mutant.replacement ===
      `${original.slice(0, focus.start - start)}${focus.replacement}${original.slice(focus.end - start)}`
  ) {
    return { ...focus, change: mutant }
  }
  return mutant
}
