import type { TimeEstimator } from '../../cli/create-time-estimator'
import type { RunEvent } from '../run/run-event'

/**
 * Progress of a run as the live page shows it, as the terminal shows it on its
 * line.
 */
export interface LiveProgress {
  /**
   * Counts of the mutants decided so far, or null before the first count.
   */
  verdicts: Omit<Extract<RunEvent, { kind: 'verdicts' }>, 'kind'> | null

  /**
   * Estimate of the time left in the running run of the test runner, or null.
   */
  estimator: TimeEstimator | null

  /**
   * Units of the phase, or null when unknown, as in the dry run.
   */
  total: number | null

  /**
   * Last note of the run, such as why the dry run runs again, or null.
   */
  note: string | null

  /**
   * When the phase started, in milliseconds of `performance.now()` of the page.
   */
  started: number

  /**
   * Name of the phase, as the terminal names it.
   */
  label: string

  /**
   * Units finished in the phase so far.
   */
  done: number
}
