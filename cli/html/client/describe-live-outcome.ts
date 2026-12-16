import type { LiveToast } from '../../../types/html/live-toast'
import type { LiveState } from '../../../types/html/live-state'

/**
 * Words how the last run of the server of `mootant run --ui` ended, for a
 * notification of the page: done with its report, stopped, or failed and why.
 *
 * @param state - State of the server.
 * @returns The notification, or null while a run goes or before one ended.
 */
export function describeLiveOutcome(state: LiveState): LiveToast | null {
  if (state.status !== 'idle' || state.outcome === null) {
    return null
  }
  let command = state.command ?? ''
  if (state.outcome === 'done') {
    return { title: `Done: ${command}`, kind: 'done', text: null }
  }
  if (state.outcome === 'stopped') {
    return { title: `Stopped: ${command}`, kind: 'stopped', text: null }
  }
  return { title: `Failed: ${command}`, text: state.message, kind: 'error' }
}
