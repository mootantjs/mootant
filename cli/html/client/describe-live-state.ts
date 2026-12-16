import type { LiveState } from '../../../types/html/live-state'

/**
 * Words the state of the server of `mootant run --ui` for the status line of
 * the page: the run that goes, or a hint before the first one. How a run ended
 * is a notification instead (`describeLiveOutcome`), so the line is empty
 * between runs. A run that does not stop for a while gets a hint to end
 * Mootant, since a test runner that hangs, such as in its global setup, may not
 * notice Stop.
 *
 * @param state - State of the server.
 * @param stalled - Whether the run has been stopping for a while.
 * @returns Text of the status line.
 */
export function describeLiveState(state: LiveState, stalled: boolean): string {
  let command = state.command ?? ''
  if (state.status === 'running') {
    return `Running ${command}`
  }
  if (state.status === 'stopping') {
    return stalled ?
        `Still stopping ${command}. If it does not end, press Ctrl+C in the terminal to end Mootant.`
      : `Stopping ${command}`
  }
  if (state.run === 0) {
    return 'Nothing has run yet: run the command from the header, or a folder or a file from the list.'
  }
  return ''
}
