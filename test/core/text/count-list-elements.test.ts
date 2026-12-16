import type { ExpressionStatement } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { countListElements } from '../../../core/text/count-list-elements'
import { unwrapExpression } from '../../../core/tree/unwrap-expression'
import { createTestFile } from '../../helpers/create-test-file'

describe('countListElements', () => {
  it.each([
    ['[a, , b]', 3],
    ['[]', 0],
    ['(a, b, c)', 3],
    ['f(a, ...b)', 2],
    ['new C()', 0],
  ])('counts the elements of %s', (source, count) => {
    let { parsed } = createTestFile(source)
    let [statement] = parsed.program.body

    expect(
      countListElements(
        unwrapExpression((statement as ExpressionStatement).expression),
      ),
    ).toBe(count)
  })
})
