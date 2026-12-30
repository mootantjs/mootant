/**
 * Times of the head against the times of the base, pair by pair.
 */
export interface TimeComparison {
  /**
   * Pairs in which the head took longer.
   */
  slowerPairs: number

  /**
   * Whether the head is slower beyond the noise of the machine.
   */
  isSlower: boolean

  /**
   * Time of the head divided by the time of the base, for each pair.
   */
  ratios: number[]

  /**
   * Median of the ratios.
   */
  ratio: number

  /**
   * Median of the differences in milliseconds.
   */
  delta: number
}
