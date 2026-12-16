import type { RunEvent } from '../run/run-event'

/**
 * Event of a run of `mootant run --ui`, as its `run` event sends it.
 */
export interface LiveRunEvent {
  /**
   * What the run reported, as `onProgress` of `runMutants` gets it.
   */
  event: RunEvent

  /**
   * Milliseconds from the start of the run to the event.
   */
  time: number

  /**
   * Number of the run, from 1.
   */
  run: number
}
