import type { LiveRunEvent } from '../../../types/html/live-run-event'
import type { LiveState } from '../../../types/html/live-state'

/**
 * What the page does with the events of the server of `mootant run --ui`.
 */
interface LiveHandlers {
  /**
   * Takes another report, by its number.
   *
   * @param data - Number of the report.
   */
  report(data: { report: number }): void

  /**
   * Takes an event of the run that goes.
   *
   * @param data - Event, its run and its time.
   */
  run(data: LiveRunEvent): void

  /**
   * Takes the state of the server, which comes first after every connection.
   *
   * @param data - Status of the server, how its last run ended and the number
   *   of its report.
   */
  state(data: LiveState): void

  /**
   * Notes that the connection was lost; the browser tries again by itself.
   */
  lost(): void
}

/**
 * Follows the server-sent events of the server of `mootant run --ui` at
 * `/events`: its state, the events of the run that goes and new reports. The
 * built-in `error` event of `EventSource` only ever means a lost connection.
 *
 * @param window - Window of the page.
 * @param handlers - What to do with each event.
 * @returns Function that stops following the events.
 */
export function connectEvents(
  window: typeof globalThis,
  handlers: LiveHandlers,
): () => void {
  let source = new window.EventSource('/events')
  /**
   * Reads the JSON data of an event.
   *
   * @param event - Event of the server.
   * @returns The data.
   */
  function read(event: Event): unknown {
    return JSON.parse((event as MessageEvent<string>).data)
  }
  source.addEventListener('state', event => {
    handlers.state(read(event) as LiveState)
  })
  source.addEventListener('run', event => {
    handlers.run(read(event) as LiveRunEvent)
  })
  source.addEventListener('report', event => {
    handlers.report(read(event) as { report: number })
  })
  source.addEventListener('error', () => {
    handlers.lost()
  })
  return () => {
    source.close()
  }
}
