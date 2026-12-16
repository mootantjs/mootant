import type { RunEvent } from '../run/run-event'

/**
 * What a run of `mootant run --ui` gets besides its options.
 */
export interface LiveRun {
  /**
   * Takes each event of the run, for the pages to show its progress.
   *
   * @param event - What the run reported, such as the end of a unit.
   */
  onProgress(event: RunEvent): void

  /**
   * Controller of the run: Stop on the page aborts it, and so does a signal the
   * watch of the run gets.
   */
  controller: AbortController
}
