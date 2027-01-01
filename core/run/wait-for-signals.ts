import { setImmediate as nextTurn } from 'node:timers/promises'

/**
 * Waits until Node handled every signal this process got before the call. Node
 * hands a signal to its listeners in the phase of the event loop that polls for
 * events, after all other events of that phase, so code that an event of the
 * same phase runs, such as the end of a test process, is ahead of a signal that
 * came first. One turn is not enough there, as `setImmediate` runs right after
 * the phase that is on; between the first turn and the second the loop goes
 * through a whole polling phase.
 */
export async function waitForSignals(): Promise<void> {
  await nextTurn()
  await nextTurn()
}
