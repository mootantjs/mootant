import type { Sample } from './sample'

/**
 * Measurements of one scenario.
 */
export interface ScenarioResult {
  /**
   * Why the builds could not be compared, or null. The first line says it, and
   * the output of mootant may follow. The other fields say nothing then.
   */
  problem: string | null

  /**
   * What the head reports in another way than the base, a line each: mutants,
   * verdicts and runs of the test runner.
   */
  differences: string[]

  /**
   * Pairs in the order they ran, without the warm-up.
   */
  pairs: Pair[]

  /**
   * Heading of its row in the report.
   */
  name: string
}

/**
 * Two runs in a row, one of each build.
 */
export interface Pair {
  /**
   * Which build ran first: the base in `AB`, the head in `BA`.
   */
  order: 'AB' | 'BA'

  /**
   * Run of the commit to compare with.
   */
  base: Sample

  /**
   * Run of the commit to check.
   */
  head: Sample
}
