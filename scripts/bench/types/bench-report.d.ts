/**
 * Mutant of a JSON report of mootant, as the bench compares it.
 */
export interface BenchMutant {
  /**
   * Status with its evidence: the cause, the test file and the test. Durations
   * and messages stay out, since they differ from run to run.
   */
  verdict: string

  /**
   * Name of the mutator.
   */
  mutator: string

  /**
   * Status alone.
   */
  status: string

  /**
   * File, line and column.
   */
  place: string
}

/**
 * What the bench reads from a JSON report of mootant.
 */
export interface BenchReport {
  /**
   * Mutants by id.
   */
  mutants: Map<string, BenchMutant>

  /**
   * Test runner with its runs by kind and the mutants from the cache, such as
   * `jest: dry 1, isolated 2`, or `none` for a list.
   */
  runs: string
}
