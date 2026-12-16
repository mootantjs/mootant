import { describe, expect, it } from 'vitest'

import { measureParts } from '../../../cli/terminal/measure-parts'

/**
 * The escape character, U+001B, which starts the escape codes of a terminal.
 */
const ESCAPE = '\u{1B}'

describe('measureParts', () => {
  it('adds the reserved room or the text of each part and the separators', () => {
    expect(
      measureParts(
        [
          { text: `${ESCAPE}[90m123${ESCAPE}[39m`, width: 2, rank: 1 },
          { width: 6, text: '', rank: 2 },
        ],
        ' · ',
      ),
    ).toBe(12)
    expect(measureParts([], ' · ')).toBe(0)
  })
})
