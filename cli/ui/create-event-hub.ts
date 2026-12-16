import type { ServerResponse } from 'node:http'

/**
 * Milliseconds between the comments that keep a quiet event stream open, as
 * proxies and browsers may close one that sends nothing for long.
 */
const HEARTBEAT = 25_000

/**
 * Pages that follow the server over server-sent events.
 */
export interface EventHub {
  /**
   * Turns a response into an event stream that stays open: sends its headers
   * and the first events, then every event sent to all pages, until the page
   * goes away or the hub closes. After the hub closed, it ends the response.
   *
   * @param response - Response to a request for the events.
   * @param first - Events only this page gets first, such as the state.
   */
  add(response: ServerResponse, first: HubEvent[]): void

  /**
   * Sends an event to every page. A page that went away is skipped, so a write
   * never throws.
   *
   * @param event - Event to send.
   */
  send(event: HubEvent): void

  /**
   * Ends every stream and stops the heartbeat.
   */
  close(): void
}

/**
 * Event of a server-sent event stream.
 */
export interface HubEvent {
  /**
   * Data of the event, sent as JSON.
   */
  data: unknown

  /**
   * What the event tells, which the pages listen to: `state`, `run` or
   * `report`.
   */
  name: string
}

/**
 * Creates the hub of the pages that follow the server: each gets a stream of
 * server-sent events, which the browser opens again by itself after a lost
 * connection, and a comment every 25 seconds keeps a quiet stream open. The
 * heartbeat timer never holds the process. Writes go only to streams that are
 * still open, and an error of a stream is ignored, so a page that goes away
 * never ends the process.
 *
 * @returns Functions that add a page, send an event to every page and close
 *   every stream.
 */
export function createEventHub(): EventHub {
  let responses = new Set<ServerResponse>()
  let closed = false
  /**
   * Writes text to a page that is still there.
   *
   * @param response - Event stream of the page.
   * @param text - Text to write.
   */
  function write(response: ServerResponse, text: string): void {
    if (!response.writableEnded && !response.destroyed) {
      response.write(text)
    }
  }
  let heartbeat = setInterval(() => {
    for (let response of responses) {
      write(response, ':\n\n')
    }
  }, HEARTBEAT).unref()
  return {
    add(response, first) {
      if (closed) {
        response.end()
        return
      }
      response.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
      })
      responses.add(response)
      response.on('error', () => {})
      response.on('close', () => {
        responses.delete(response)
      })
      write(response, first.map(event => formatEvent(event)).join(''))
    },
    close() {
      closed = true
      clearInterval(heartbeat)
      let open = [...responses]
      responses.clear()
      for (let response of open) {
        response.end()
      }
    },
    send(event) {
      let text = formatEvent(event)
      for (let response of responses) {
        write(response, text)
      }
    },
  }
}

/**
 * Formats an event of a server-sent event stream. JSON holds no line break, so
 * the data takes one line.
 *
 * @param event - Event to format.
 * @returns Text of the event.
 */
function formatEvent(event: HubEvent): string {
  return `event: ${event.name}\ndata: ${JSON.stringify(event.data)}\n\n`
}
