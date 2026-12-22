/**
 * Change of a text as the page shows it: a range of the file, the whole text
 * written in its place and, when there is one, the part of the range the change
 * amounts to.
 */
export interface ShownChange {
  /**
   * Part of the range the change amounts to, when the mutator names one, the
   * change removes an array element, an object member or an argument with its
   * comma, or Mootant places a change of a JSX attribute, tag or child on the
   * element around it.
   */
  focus?: { replacement: string; start: number; end: number }

  /**
   * Text written in place of the range.
   */
  replacement: string

  /**
   * Offset of the first replaced code unit.
   */
  start: number

  /**
   * Offset just past the last replaced code unit.
   */
  end: number
}
