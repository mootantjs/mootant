import { describe, expect, it } from 'vitest'

import { getDryDeadline } from '../../../adapters/bun/get-dry-deadline'
import { createBunOpen } from '../../helpers/create-bun-open'
import { createBunTry } from '../../helpers/create-bun-try'

/**
 * Budgets of a dry run.
 */
const TIMEOUTS = { file: 60_000, test: 30_000 }

describe('getDryDeadline', () => {
  it('gives a process the budget of a file from its last record while no test runs', () => {
    let records = [
      createBunOpen({ timeout: 500, name: 'a' }),
      createBunTry({ name: 'a' }),
    ]

    expect(getDryDeadline({ records: [], spawned: 0, last: 7 }, TIMEOUTS)).toBe(
      60_007,
    )
    expect(getDryDeadline({ spawned: 0, last: 9, records }, TIMEOUTS)).toBe(
      60_009,
    )
  })

  it('gives a test its budget and the longest limit of those that run', () => {
    let records = [
      createBunOpen({ timeout: 900, name: 'a', seq: 0 }),
      createBunOpen({ timeout: 5000, name: 'b', seq: 1 }),
    ]

    expect(getDryDeadline({ spawned: 0, last: 1, records }, TIMEOUTS)).toBe(
      35_001,
    )
  })

  it('adds nothing for a test without a limit', () => {
    let records = [createBunOpen({ timeout: 0, name: 'a' })]

    expect(getDryDeadline({ spawned: 0, last: 1, records }, TIMEOUTS)).toBe(
      30_001,
    )
  })
})
