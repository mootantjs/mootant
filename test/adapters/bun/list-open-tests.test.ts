import { describe, expect, it } from 'vitest'

import { listOpenTests } from '../../../adapters/bun/list-open-tests'
import { createBunOpen } from '../../helpers/create-bun-open'
import { createBunTry } from '../../helpers/create-bun-try'

describe('listOpenTests', () => {
  it('lists the tests whose last attempt has not ended, in the order they began', () => {
    let retried = createBunOpen({ name: 'retried', seq: 0 })
    let overlapping = createBunOpen({ name: 'overlapping', seq: 2 })

    expect(
      listOpenTests([
        { kind: 'start', early: [], time: 0 },
        createBunOpen({ name: 'retried', seq: 0 }),
        createBunTry({ name: 'retried', failed: true, seq: 0 }),
        createBunOpen({ name: 'ended', seq: 1 }),
        overlapping,
        createBunTry({ name: 'ended', seq: 1 }),
        retried,
      ]),
    ).toStrictEqual([overlapping, retried])
  })

  it('lists none before the first test', () => {
    expect(
      listOpenTests([{ file: '/p/a.test.ts', kind: 'load' }]),
    ).toStrictEqual([])
  })
})
