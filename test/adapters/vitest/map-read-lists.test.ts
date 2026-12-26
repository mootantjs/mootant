import { describe, expect, it } from 'vitest'

import { mapReadLists } from '../../../adapters/vitest/map-read-lists'

/**
 * Changes a list into its length, which may be 0.
 *
 * @param list - Any list.
 * @returns Number of its items.
 */
function measure(list: string[]): number {
  return list.length
}

describe('mapReadLists', () => {
  it('changes the lists of test files and leaves files without one', () => {
    let files = [
      { dependencies: ['a.ts'], file: 'a.test.ts' },
      { dependencies: null, file: 'b.test.ts' },
      { file: 'c.test.ts', dependencies: [] },
      { file: 'd.test.ts' },
    ]
    let result = { tests: [], files }

    expect(mapReadLists(result, measure)).toStrictEqual({
      files: [
        { file: 'a.test.ts', dependencies: 1 },
        { dependencies: null, file: 'b.test.ts' },
        { file: 'c.test.ts', dependencies: 0 },
        { file: 'd.test.ts' },
      ],
      tests: [],
    })
    expect(files[0]!.dependencies).toStrictEqual(['a.ts'])
  })

  it('changes the lists of isolated units and leaves units without inputs', () => {
    let units = [
      {
        inputs: { dependencies: ['a.ts', 'b.ts'], environment: ['CI'] },
        unit: 1,
      },
      { inputs: null, unit: 2 },
      { unit: 3 },
    ]

    expect(mapReadLists({ units }, measure)).toStrictEqual({
      units: [
        { inputs: { environment: ['CI'], dependencies: 2 }, unit: 1 },
        { inputs: null, unit: 2 },
        { unit: 3 },
      ],
    })
  })

  it('changes the lists of the units of a batch and leaves the rest', () => {
    let batch = { inputs: [{ dependencies: ['a.ts'], unit: 1 }], tries: [] }

    expect(mapReadLists(batch, measure)).toStrictEqual({
      inputs: [{ dependencies: 1, unit: 1 }],
      tries: [],
    })
    expect(mapReadLists({}, measure)).toStrictEqual({})
    expect(mapReadLists({ units: [] }, measure)).toStrictEqual({ units: [] })
  })
})
