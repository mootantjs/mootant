import { describe, expect, it } from 'vitest'

import { describeOddUnits } from '../../../adapters/bun/describe-odd-units'

describe('describeOddUnits', () => {
  it('names the version of Bun, the first unit and how many there were', () => {
    let first = 'a.test.ts: no test "b" in the report, which ran'

    expect(describeOddUnits({ count: 1, first }, '1.6.0')).toStrictEqual({
      message:
        'mootant could not read what Bun 1.6.0 told of a run of a.test.ts: no test "b" in the report, which ran. Its mutant has no verdict from it.',
      code: 'worker-crash',
      severity: 'warning',
      column: null,
      line: null,
      file: null,
    })
    expect(describeOddUnits({ count: 3, first }, '1.6.0').message).toBe(
      'mootant could not read what Bun 1.6.0 told of 3 runs of test files, the first one of a.test.ts: no test "b" in the report, which ran. Their mutants have no verdict from them.',
    )
  })
})
