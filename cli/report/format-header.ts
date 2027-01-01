import type { TextStyle } from '../../types/cli/text-style'

import { getMaxDisplayWidth } from '../terminal/get-max-display-width'
import { getDisplayWidth } from '../terminal/get-display-width'
import { cutToWidth } from '../terminal/cut-to-width'
import { getSymbols } from '../terminal/get-symbols'

/**
 * Fewest columns the header spans, so a short report still sets the note apart.
 */
const MIN_WIDTH = 60

/**
 * Most columns the header spans when the body is wider, so the note stays near
 * the rows on a wide terminal or in a file.
 */
const MAX_WIDTH = 100

/**
 * Formats the first line of a text report: a mark and the command on the left,
 * notes such as the test runner on the right, ending where the widest line of
 * the body ends, within 60 to 100 columns and the width of the output. The
 * command is cut when wider than the output; notes that do not fit next to the
 * command are left out, the first ones first.
 *
 * @param title - Command and notes of the header.
 * @param title.command - Command as typed, such as `mootant run src --fast`.
 * @param title.notes - Texts on the right, the least important first, such as
 *   `mootant 0.7.0` and `vitest 5.0.4`.
 * @param body - The rest of the report, which the notes line up with.
 * @param style - Colors, width and symbols of the output.
 * @returns One line.
 */
export function formatHeader(
  title: { notes: readonly string[]; command: string },
  body: string,
  style: TextStyle,
): string {
  let { command, notes } = title
  let { colors } = style
  let { separator, ellipsis, dot } = getSymbols(style.unicode)
  let shown = cutToWidth(command, {
    width: style.width - getDisplayWidth(`${dot} `),
    ellipsis,
  })
  let line = `${colors.greenBright(dot)} ${colors.bold(shown)}`
  let taken = getDisplayWidth(`${dot} ${shown}  `)
  let note = notes
    .map((_note, index) => notes.slice(index).join(` ${separator} `))
    .find(text => taken + getDisplayWidth(text) <= style.width)
  if (note === undefined) {
    return line
  }
  let widest = getMaxDisplayWidth(body.split('\n'))
  let needed = taken + getDisplayWidth(note)
  let width = Math.min(
    style.width,
    Math.max(needed, MIN_WIDTH, Math.min(MAX_WIDTH, widest)),
  )
  return `${line}${' '.repeat(width - needed + 2)}${colors.gray(note)}`
}
