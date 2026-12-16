import type { IncomingMessage, ServerResponse, Server } from 'node:http'

import { createServer } from 'node:http'

import { readJsonBody } from './read-json-body'

/**
 * Headers of every response, the event stream too: nothing is cached, sniffed,
 * framed or referred.
 */
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
}

/**
 * Host names the server answers to. A site whose own host name resolves to this
 * machine still sends that name, so its pages cannot read the server.
 */
const HOSTS = new Set(['127.0.0.1', 'localhost'])

/**
 * What the server of `mootant run --ui` serves.
 */
interface UiRoutes {
  /**
   * Turns a response into the event stream of a page.
   *
   * @param response - Response to `GET /events`.
   */
  events(response: ServerResponse): void

  /**
   * Starts the run a request asks for.
   *
   * @param body - Parsed JSON of the request.
   * @returns The answer.
   */
  run(body: unknown): Reply

  /**
   * JSON of the report the page shows.
   *
   * @returns The text.
   */
  report(): string

  /**
   * HTML of the page.
   *
   * @returns The text.
   */
  page(): string

  /**
   * Stops the run that goes.
   *
   * @returns The answer.
   */
  stop(): Reply

  /**
   * Secret that requests to start or stop a run send in the `x-mootant-token`
   * header.
   */
  token: string
}

/**
 * Response the server sends.
 */
interface Answer {
  /**
   * Status of the response.
   */
  status: number

  /**
   * Media type of the body.
   */
  type: string

  /**
   * Body of the response.
   */
  body: string
}

/**
 * Answer of a request that starts or stops a run.
 */
interface Reply {
  /**
   * Why the request was refused, or null.
   */
  message: string | null

  /**
   * Status of the response.
   */
  status: number
}

/**
 * Creates the server of `mootant run --ui`. It answers only requests for the
 * host names `127.0.0.1` and `localhost` (403 otherwise), so a site whose host
 * name points here cannot read it, and it sends no CORS headers. `GET /` is the
 * page, `GET /events` its event stream and `GET /report.json` its report; `POST
 * /run` and `POST /stop` need the token in the `x-mootant-token` header (403)
 * and a JSON body of `application/json` (415, 413 over 64 KiB, 400 when not
 * JSON). Every other request gets 404. A request that fails gets 500, and no
 * error of a request or of the server ends the process.
 *
 * @param routes - What the server serves.
 * @returns The server, not yet listening.
 */
export function createUiServer(routes: UiRoutes): Server {
  /**
   * Answers a request.
   *
   * @param request - Request to answer.
   * @param response - Its response.
   */
  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.on('error', () => {})
    for (let [name, value] of Object.entries(HEADERS)) {
      response.setHeader(name, value)
    }
    try {
      let host = (request.headers.host ?? '').replace(/:\d*$/u, '')
      if (!HOSTS.has(host)) {
        send(response, { type: 'text/plain', body: 'Forbidden', status: 403 })
        return
      }
      let { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1')
      let route = `${request.method} ${pathname}`
      if (route === 'GET /') {
        send(response, { body: routes.page(), type: 'text/html', status: 200 })
        return
      }
      if (route === 'GET /events') {
        routes.events(response)
        return
      }
      if (route === 'GET /report.json') {
        send(response, {
          type: 'application/json',
          body: routes.report(),
          status: 200,
        })
        return
      }
      if (route !== 'POST /run' && route !== 'POST /stop') {
        send(response, { type: 'text/plain', body: 'Not found', status: 404 })
        return
      }
      if (request.headers['x-mootant-token'] !== routes.token) {
        send(response, answerJson({ message: 'Forbidden', status: 403 }))
        return
      }
      let type = request.headers['content-type'] ?? ''
      if (type.split(';', 1)[0]!.trim().toLowerCase() !== 'application/json') {
        send(
          response,
          answerJson({ message: 'The request must be JSON.', status: 415 }),
        )
        return
      }
      let body = await readJsonBody(request)
      if ('status' in body) {
        send(response, answerJson(body))
        return
      }
      send(
        response,
        answerJson(
          route === 'POST /run' ? routes.run(body.value) : routes.stop(),
        ),
      )
    } catch {
      if (response.headersSent) {
        response.destroy()
      } else {
        send(response, { type: 'text/plain', body: 'Error', status: 500 })
      }
    }
  }
  let server = createServer((request, response) => {
    void handle(request, response)
  })
  server.on('error', () => {})
  return server
}

/**
 * Builds the JSON answer of a request that starts or stops a run.
 *
 * @param reply - Status and message.
 * @returns Status, type and JSON text of the answer.
 */
function answerJson(reply: Reply): Answer {
  return {
    body: JSON.stringify(
      reply.message === null ? {} : { message: reply.message },
    ),
    type: 'application/json',
    status: reply.status,
  }
}

/**
 * Sends a whole response, over the headers every response has.
 *
 * @param response - Response to send.
 * @param answer - Status, media type and body.
 */
function send(response: ServerResponse, answer: Answer): void {
  response.writeHead(answer.status, {
    'content-type': `${answer.type}; charset=utf-8`,
  })
  response.end(answer.body)
}
