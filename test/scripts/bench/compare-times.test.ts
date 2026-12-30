import { describe, expect, it } from 'vitest'

import { compareTimes } from '../../../scripts/bench/compare-times'

/**
 * Times of seven runs with the noise of a quiet machine.
 */
const BASE = [105, 107, 104, 130, 106, 105, 103]

describe('compareTimes', () => {
  it('finds a delay of 150 ms', () => {
    expect(
      compareTimes(
        BASE,
        BASE.map(ms => ms + 150),
      ),
    ).toMatchObject({ isSlower: true, slowerPairs: 7, delta: 150 })
  })

  it('finds a tenth more on a short command', () => {
    let base = Array.from({ length: 7 }, () => 118)

    expect(
      compareTimes(
        base,
        base.map(ms => ms * 1.1),
      ).isSlower,
    ).toBe(true)
  })

  it('gives the ratio of each pair and its median', () => {
    let { ratios, ratio } = compareTimes([100, 200, 400], [300, 200, 200])

    expect(ratios).toStrictEqual([3, 1, 0.5])
    expect(ratio).toBe(1)
  })

  it('compares pairs, not the medians of the builds', () => {
    let base = [100, 200, 300, 400, 500, 600, 700]

    expect(
      compareTimes(
        base,
        base.map(ms => ms + 30),
      ).delta,
    ).toBe(30)
  })

  it.each([
    { change: 'at most 10 ms', base: 100, head: 110 },
    { change: 'at most 5%', base: 1000, head: 1050 },
    { change: 'a gain', head: 100, base: 250 },
    { change: 'no change', base: 100, head: 100 },
  ])('ignores $change', ({ base, head }) => {
    expect(
      compareTimes(
        Array.from({ length: 7 }, () => base),
        Array.from({ length: 7 }, () => head),
      ).isSlower,
    ).toBe(false)
  })

  it('needs six slower pairs out of seven', () => {
    let base = Array.from({ length: 7 }, () => 100)

    expect(
      compareTimes(base, [200, 200, 200, 200, 200, 200, 90]),
    ).toMatchObject({ isSlower: true, slowerPairs: 6 })
    expect(compareTimes(base, [200, 200, 200, 200, 200, 90, 90])).toMatchObject(
      { isSlower: false, slowerPairs: 5 },
    )
  })
})
