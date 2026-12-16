/**
 * State of the server of `mootant run --ui`, as its `state` event sends it.
 */
export interface LiveState {
  /**
   * How the last run that ended went: its report came, Stop interrupted it, or
   * it failed; null before a run ended.
   */
  outcome: 'stopped' | 'failed' | 'done' | null

  /**
   * Whether a run goes, and whether Stop asked it to end.
   */
  status: 'stopping' | 'running' | 'idle'

  /**
   * Command line of the run that goes, else of the last run, or null before the
   * first one.
   */
  command: string | null

  /**
   * Milliseconds since the run that goes started, or null without one.
   */
  elapsed: number | null

  /**
   * Why the last run failed, or null.
   */
  message: string | null

  /**
   * Number of the report the page should show: 0 before the first run that ends
   * with a result, one more after each.
   */
  report: number

  /**
   * Number of the run that goes, else of the last run, from 1, or 0 before the
   * first one.
   */
  run: number
}
