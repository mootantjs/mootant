import { describe, expect, it } from 'vitest'

import { formatCoveringTest } from '../../../cli/report/format-covering-test'

describe('formatCoveringTest', () => {
  it('names the file, the line and the name in quotes', () => {
    expect(
      formatCoveringTest({
        name: 'getDiscount > gives members 5% off',
        file: 'test/price.test.ts',
        line: 10,
      }),
    ).toBe('test/price.test.ts:10 "getDiscount > gives members 5% off"')
  })

  it.each([undefined, null])(
    'leaves the line out when it is %s, and keeps a name with quotes and line breaks on one line',
    line => {
      expect(
        formatCoveringTest({
          name: 'renders "a"\n  in\n\n  b',
          file: 'test/a.test.ts',
          line,
        }),
      ).toBe(String.raw`test/a.test.ts "renders \"a\"⏎in⏎b"`)
    },
  )
})
