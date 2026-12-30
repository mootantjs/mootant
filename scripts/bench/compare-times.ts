import type { TimeComparison } from './types/time-comparison'

import { getMedian } from './get-median.ts'

/**
 * Median ratio above which the head may be slower.
 */
const SLOW_RATIO = 1.05

/**
 * Median difference in milliseconds above which the head may be slower. Two
 * builds of one commit differ by up to 3 ms on the short commands, for which 5%
 * is not much more.
 */
const SLOW_DELTA = 10

/**
 * Pairs out of seven that have to be slower.
 */
const SLOW_PAIRS = 6

/**
 * Compares the times of two builds pair by pair. The head counts as slower only
 * when the ratio, the difference and the number of slower pairs all pass their
 * limits, since one of them alone also passes on two builds of one commit.
 *
 * @param base - Milliseconds of the base, one for each pair.
 * @param head - Milliseconds of the head in the same order.
 * @returns Medians and whether the head is slower.
 */
export function compareTimes(base: number[], head: number[]): TimeComparison {
  let deltas = head.map((ms, index) => ms - base[index]!)
  let ratios = head.map((ms, index) => ms / base[index]!)
  let slowerPairs = deltas.filter(delta => delta > 0).length
  let delta = getMedian(deltas)
  let ratio = getMedian(ratios)
  return {
    isSlower:
      ratio > SLOW_RATIO && delta > SLOW_DELTA && slowerPairs >= SLOW_PAIRS,
    slowerPairs,
    ratios,
    delta,
    ratio,
  }
}
