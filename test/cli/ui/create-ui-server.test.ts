import type { OutgoingHttpHeaders, IncomingMessage, Server } from 'node:http'
import type { Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ServerResponse, request } from 'node:http'
import { text } from 'node:stream/consumers'
import { connect } from 'node:net'

import { listenOnFreePort } from '../../../cli/ui/listen-on-free-port'
import { createUiServer } from '../../../cli/ui/create-ui-server'

/**
 * Secret of the session that the routes of the tests hold.
 */
const TOKEN = '0123456789abcdef'.repeat(4)

/**
 * HTML that the page route of the tests serves.
 */
const PAGE = '<!doctype html>\n<title>mootant</title>\n'

/**
 * Headers of every whole answer of the server, which keep its pages from being
 * cached, sniffed, framed or referred.
 */
const SAFE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
}

/**
 * Calls of each route when no route was called.
 */
const NO_CALLS = { events: 0, report: 0, page: 0, stop: 0, run: 0 }

/**
 * Routes of a test, whose functions the test sets.
 */
interface FakeRoutes {
  /**
   * Turns the response to `GET /events` into an event stream.
   */
  events: Mock<UiRoutes['events']>

  /**
   * JSON of the report the page shows.
   */
  report: Mock<UiRoutes['report']>

  /**
   * HTML of the page.
   */
  page: Mock<UiRoutes['page']>

  /**
   * Stops the run that goes.
   */
  stop: Mock<UiRoutes['stop']>

  /**
   * Starts the run a request asks for.
   */
  run: Mock<UiRoutes['run']>

  /**
   * Secret that requests to start or stop a run send.
   */
  token: string
}

/**
 * Response of the server as the tests compare it.
 */
interface Answer {
  /**
   * Media type, the headers that keep other sites away and any CORS header, by
   * lowercase name.
   */
  headers: Record<string, string>

  /**
   * Status of the response.
   */
  status: number

  /**
   * Text of the body.
   */
  body: string
}

/**
 * What the server serves.
 */
type UiRoutes = Parameters<typeof createUiServer>[0]

/**
 * Keeps the headers of a response that the tests compare: the media type, the
 * headers that keep other sites away and every CORS header, which the server
 * never sends.
 *
 * @param headers - Names and values of the headers of a response.
 * @returns The compared headers, by lowercase name.
 */
function pickHeaders(
  headers: Iterable<[string, string]>,
): Record<string, string> {
  return Object.fromEntries(
    [...headers].filter(
      ([name]) =>
        name === 'content-type' ||
        Object.keys(SAFE_HEADERS).includes(name) ||
        name.startsWith('access-control-'),
    ),
  )
}

/**
 * Counts the calls of each route.
 *
 * @param routes - Routes of the test.
 * @returns Number of calls by route.
 */
function countCalls(routes: FakeRoutes): typeof NO_CALLS {
  return {
    events: routes.events.mock.calls.length,
    report: routes.report.mock.calls.length,
    page: routes.page.mock.calls.length,
    stop: routes.stop.mock.calls.length,
    run: routes.run.mock.calls.length,
  }
}

/**
 * Builds a request that starts or stops a run as the page sends it: with the
 * token of the session in its header and a JSON body.
 *
 * @param body - Text of the body.
 * @param headers - Headers that differ from those the page sends.
 * @returns Method, headers and body of the request.
 */
function post(body: string, headers: Record<string, string> = {}): RequestInit {
  return {
    headers: {
      'content-type': 'application/json',
      'x-mootant-token': TOKEN,
      ...headers,
    },
    method: 'POST',
    body,
  }
}

/**
 * Builds a whole answer of the server as the tests compare it, with the headers
 * that every such answer has.
 *
 * @param status - Status of the response.
 * @param type - Media type of the body, without its charset.
 * @param body - Text of the body.
 * @returns Status, compared headers and body.
 */
function createAnswer(status: number, type: string, body: string): Answer {
  return {
    headers: { ...SAFE_HEADERS, 'content-type': `${type}; charset=utf-8` },
    status,
    body,
  }
}

describe('createUiServer', () => {
  let routes: FakeRoutes
  let server: Server
  let port: number

  /**
   * Sends a request to the server with the global fetch, as a page does.
   *
   * @param path - Path and query of the request.
   * @param init - Method, headers and body of the request.
   * @returns Status, compared headers and text of the response.
   */
  async function call(path: string, init: RequestInit = {}): Promise<Answer> {
    let response = await fetch(`http://127.0.0.1:${port}${path}`, init)
    return {
      headers: pickHeaders(response.headers),
      body: await response.text(),
      status: response.status,
    }
  }

  /**
   * Sends a request with `node:http`, for what fetch cannot send: a host of its
   * own or a path with dot segments, which fetch would resolve.
   *
   * @param options - Path of the request, and its method, headers and body when
   *   they differ from a GET without a body.
   * @param options.headers - Headers of the request, a host among them.
   * @param options.method - Method of the request.
   * @param options.body - Text of the body.
   * @param options.path - Path of the request, sent as given.
   * @returns Status, compared headers and text of the response.
   */
  async function callRaw(options: {
    headers?: OutgoingHttpHeaders
    method?: string
    body?: string
    path: string
  }): Promise<Answer> {
    let { body = '', ...rest } = options
    let response = await new Promise<IncomingMessage>((resolve, reject) => {
      request({ ...rest, host: '127.0.0.1', agent: false, port }, resolve)
        .on('error', reject)
        .end(body)
    })
    return {
      headers: pickHeaders(
        Object.entries(response.headers).map(([name, value]) => [
          name,
          String(value),
        ]),
      ),
      status: response.statusCode!,
      body: await text(response),
    }
  }

  beforeEach(async () => {
    routes = {
      stop: vi.fn<UiRoutes['stop']>(() => ({ message: null, status: 202 })),
      run: vi.fn<UiRoutes['run']>(() => ({ message: null, status: 202 })),
      report: vi.fn<UiRoutes['report']>(() => '{"mutants":[]}'),
      page: vi.fn<UiRoutes['page']>(() => PAGE),
      events: vi.fn<UiRoutes['events']>(),
      token: TOKEN,
    }
    server = createUiServer(routes)
    port = await listenOnFreePort(server)
  })

  afterEach(async () => {
    let closed = new Promise(resolve => {
      server.close(resolve)
    })
    server.closeAllConnections()
    await closed
  })

  it('serves the page at the root, whatever the query', async () => {
    await expect(call('/')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
    await expect(call('/?theme=dark')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
    expect(routes.page.mock.calls).toStrictEqual([[], []])
  })

  it('hands the response of GET /events to the events route, which streams to the page', async () => {
    routes.events.mockImplementation(response => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write('event: state\ndata: {"status":"idle"}\n\n')
    })
    let controller = new AbortController()
    let response = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
    })
    let reader = response.body!.getReader()
    let { value } = await reader.read()
    controller.abort()

    expect(response.status).toBe(200)
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'x-content-type-options': 'nosniff',
      'content-type': 'text/event-stream',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
    })
    expect(Buffer.from(value!).toString('utf8')).toBe(
      'event: state\ndata: {"status":"idle"}\n\n',
    )
    expect(routes.events).toHaveBeenCalledExactlyOnceWith(
      expect.any(ServerResponse),
    )
    expect(countCalls(routes)).toStrictEqual({ ...NO_CALLS, events: 1 })
  })

  it('serves the report of the page as JSON', async () => {
    await expect(call('/report.json')).resolves.toStrictEqual(
      createAnswer(200, 'application/json', '{"mutants":[]}'),
    )
    expect(routes.report).toHaveBeenCalledExactlyOnceWith()
  })

  it.each([
    { method: 'HEAD', path: '/', body: '' },
    { body: 'Not found', path: '/src/x.js', method: 'GET' },
    { path: '/index.html', body: 'Not found', method: 'GET' },
    { body: 'Not found', method: 'GET', path: '/run' },
    { body: 'Not found', method: 'GET', path: '/stop' },
    { body: 'Not found', method: 'POST', path: '/' },
    { path: '/report.json', body: 'Not found', method: 'POST' },
    { body: 'Not found', path: '/events', method: 'POST' },
    { body: 'Not found', method: 'PUT', path: '/run' },
  ])('answers $method $path with 404', async ({ method, body, path }) => {
    await expect(call(path, { method })).resolves.toStrictEqual(
      createAnswer(404, 'text/plain', body),
    )
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it('answers a preflight request of another site with 404 and no CORS headers', async () => {
    await expect(
      call('/run', {
        headers: {
          'access-control-request-headers': 'content-type, x-mootant-token',
          'access-control-request-method': 'POST',
          origin: 'https://evil.example',
        },
        method: 'OPTIONS',
      }),
    ).resolves.toStrictEqual(createAnswer(404, 'text/plain', 'Not found'))
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    { path: '/../package.json' },
    { path: '/%2e%2e/package.json' },
    { path: '/src/../../package.json' },
  ])('serves no file for the raw path $path', async ({ path }) => {
    await expect(callRaw({ path })).resolves.toStrictEqual(
      createAnswer(404, 'text/plain', 'Not found'),
    )
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    { host: 'evil.example' },
    { host: 'evil.example:5173' },
    { host: 'localhost.evil.example' },
    { host: '127.0.0.1.evil.example:5173' },
    { host: '[::1]:5173' },
    { host: 'localhost:x' },
  ])('refuses the host $host with 403 before any route', async ({ host }) => {
    let forbidden = createAnswer(403, 'text/plain', 'Forbidden')

    await expect(
      callRaw({ headers: { host }, path: '/' }),
    ).resolves.toStrictEqual(forbidden)
    await expect(
      callRaw({ headers: { host }, path: '/events' }),
    ).resolves.toStrictEqual(forbidden)
    await expect(
      callRaw({
        headers: {
          'content-type': 'application/json',
          'x-mootant-token': TOKEN,
          host,
        },
        method: 'POST',
        path: '/run',
        body: '{}',
      }),
    ).resolves.toStrictEqual(forbidden)
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    { host: '127.0.0.1' },
    { host: '127.0.0.1:5173' },
    { host: 'localhost' },
    { host: 'localhost:5173' },
  ])('answers the host $host', async ({ host }) => {
    await expect(
      callRaw({ headers: { host }, path: '/' }),
    ).resolves.toStrictEqual(createAnswer(200, 'text/html', PAGE))
  })

  it('refuses a request without a host with 403', async () => {
    let socket = connect(port, '127.0.0.1')
    socket.write('GET / HTTP/1.0\r\n\r\n')
    let [head, body] = (await text(socket)).split('\r\n\r\n', 2)

    expect(head!.split('\r\n', 1)).toStrictEqual(['HTTP/1.1 403 Forbidden'])
    expect(body).toBe('Forbidden')
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it('serves the page for a request that has no path', () => {
    let response = {
      setHeader: vi.fn<ServerResponse['setHeader']>(),
      writeHead: vi.fn<ServerResponse['writeHead']>(),
      end: vi.fn<ServerResponse['end']>(),
      on: vi.fn<ServerResponse['on']>(),
    }
    server.emit(
      'request',
      { headers: { host: '127.0.0.1' }, method: 'GET' } as never,
      response as never,
    )

    expect(Object.fromEntries(response.setHeader.mock.calls)).toStrictEqual(
      SAFE_HEADERS,
    )
    expect(response.writeHead).toHaveBeenCalledExactlyOnceWith(200, {
      'content-type': 'text/html; charset=utf-8',
    })
    expect(response.end).toHaveBeenCalledExactlyOnceWith(PAGE)
  })

  it.each<{ headers: Record<string, string>; given: string }>([
    { headers: { 'content-type': 'application/json' }, given: 'no token' },
    {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': 'f'.repeat(64),
      },
      given: 'another token',
    },
    {
      headers: {
        'x-mootant-token': TOKEN.toUpperCase(),
        'content-type': 'application/json',
      },
      given: 'the token in capitals',
    },
    {
      headers: { 'content-type': 'application/json', 'x-mootant-token': '' },
      given: 'an empty token',
    },
  ])('refuses to start or stop a run with $given', async ({ headers }) => {
    let forbidden = createAnswer(
      403,
      'application/json',
      '{"message":"Forbidden"}',
    )

    await expect(
      call('/run', { method: 'POST', body: '{}', headers }),
    ).resolves.toStrictEqual(forbidden)
    await expect(
      call('/stop', { method: 'POST', body: '{}', headers }),
    ).resolves.toStrictEqual(forbidden)
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    { type: 'text/plain' },
    { type: 'application/x-www-form-urlencoded' },
    { type: 'multipart/form-data; boundary=x' },
    { type: 'application/json-seq' },
  ])('refuses a body of $type with 415', async ({ type }) => {
    let refused = createAnswer(
      415,
      'application/json',
      '{"message":"The request must be JSON."}',
    )

    await expect(
      call('/run', post('{}', { 'content-type': type })),
    ).resolves.toStrictEqual(refused)
    await expect(
      call('/stop', post('{}', { 'content-type': type })),
    ).resolves.toStrictEqual(refused)
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it('refuses a body without a media type with 415', async () => {
    await expect(
      call('/run', {
        headers: { 'x-mootant-token': TOKEN },
        body: Buffer.from('{}'),
        method: 'POST',
      }),
    ).resolves.toStrictEqual(
      createAnswer(
        415,
        'application/json',
        '{"message":"The request must be JSON."}',
      ),
    )
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    { type: 'application/json' },
    { type: 'application/json; charset=utf-8' },
    { type: 'Application/JSON;charset=UTF-8' },
  ])('takes a JSON body of the type $type', async ({ type }) => {
    await expect(
      call('/run', post('{"paths":["src"]}', { 'content-type': type })),
    ).resolves.toStrictEqual(createAnswer(202, 'application/json', '{}'))
    expect(routes.run).toHaveBeenCalledExactlyOnceWith({ paths: ['src'] })
  })

  it('takes a body of 64 KiB and refuses a longer one with 413', async () => {
    let longest = JSON.stringify('a'.repeat(65_534))

    expect(longest).toHaveLength(65_536)
    await expect(call('/run', post(longest))).resolves.toStrictEqual(
      createAnswer(202, 'application/json', '{}'),
    )
    await expect(
      call('/run', post(JSON.stringify('a'.repeat(65_535)))),
    ).resolves.toStrictEqual(
      createAnswer(
        413,
        'application/json',
        '{"message":"The request is too large."}',
      ),
    )
    expect(routes.run).toHaveBeenCalledExactlyOnceWith('a'.repeat(65_534))
  })

  it('refuses a body that is not JSON with 400', async () => {
    let refused = createAnswer(
      400,
      'application/json',
      '{"message":"The request is not JSON."}',
    )

    await expect(call('/run', post('paths=src'))).resolves.toStrictEqual(
      refused,
    )
    await expect(call('/stop', post(''))).resolves.toStrictEqual(refused)
    expect(countCalls(routes)).toStrictEqual(NO_CALLS)
  })

  it.each([
    {
      headers: { 'content-type': 'text/plain', 'x-mootant-token': 'nope' },
      given: 'a wrong token and another media type',
      message: 'Forbidden',
      status: 403,
      body: '{}',
    },
    {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': 'nope',
      },
      given: 'a wrong token and a long body that is not JSON',
      body: 'x'.repeat(65_537),
      message: 'Forbidden',
      status: 403,
    },
    {
      headers: { 'content-type': 'text/plain', 'x-mootant-token': TOKEN },
      given: 'another media type and a long body that is not JSON',
      message: 'The request must be JSON.',
      body: 'x'.repeat(65_537),
      status: 415,
    },
    {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': TOKEN,
      },
      given: 'a long body that is not JSON',
      message: 'The request is too large.',
      body: 'x'.repeat(65_537),
      status: 413,
    },
  ])(
    'checks the token, the media type, the size and the JSON in turn: $given gives $status',
    async ({ message, headers, status, body }) => {
      await expect(
        call('/run', { method: 'POST', headers, body }),
      ).resolves.toStrictEqual(
        createAnswer(status, 'application/json', JSON.stringify({ message })),
      )
      expect(countCalls(routes)).toStrictEqual(NO_CALLS)
    },
  )

  it('starts a run with the parsed body and answers with the reply of the route', async () => {
    await expect(
      call('/run', post('{"mutantIds":["k3m9"]}')),
    ).resolves.toStrictEqual(createAnswer(202, 'application/json', '{}'))

    routes.run.mockReturnValue({
      message: 'A run is going; stop it first.',
      status: 409,
    })

    await expect(
      call('/run', post('{"paths":["src"]}')),
    ).resolves.toStrictEqual(
      createAnswer(
        409,
        'application/json',
        '{"message":"A run is going; stop it first."}',
      ),
    )
    expect(routes.run.mock.calls).toStrictEqual([
      [{ mutantIds: ['k3m9'] }],
      [{ paths: ['src'] }],
    ])
    expect(routes.stop).not.toHaveBeenCalled()
  })

  it('stops a run and answers with the reply of the route', async () => {
    await expect(call('/stop', post('{}'))).resolves.toStrictEqual(
      createAnswer(202, 'application/json', '{}'),
    )

    routes.stop.mockReturnValue({ message: 'No run is going.', status: 409 })

    await expect(call('/stop', post('{}'))).resolves.toStrictEqual(
      createAnswer(409, 'application/json', '{"message":"No run is going."}'),
    )
    expect(routes.stop.mock.calls).toStrictEqual([[], []])
    expect(routes.run).not.toHaveBeenCalled()
  })

  it.each([
    { route: 'page', path: '/', init: {} },
    { path: '/report.json', route: 'report', init: {} },
    { route: 'events', path: '/events', init: {} },
    { init: post('{}'), route: 'run', path: '/run' },
    { init: post('{}'), route: 'stop', path: '/stop' },
  ] as const)(
    'answers 500 when the $route route throws before it sent anything',
    async ({ route, path, init }) => {
      routes[route].mockImplementation(() => {
        throw new Error('Something broke.')
      })

      await expect(call(path, init)).resolves.toStrictEqual(
        createAnswer(500, 'text/plain', 'Error'),
      )
    },
  )

  it('cuts the connection when a route throws after it wrote the head', async () => {
    routes.events.mockImplementation(response => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      throw new Error('The stream broke.')
    })

    await expect(fetch(`http://127.0.0.1:${port}/events`)).rejects.toThrow(
      'fetch failed',
    )
    expect(routes.events.mock.calls[0]![0].destroyed).toBe(true)
    await expect(call('/')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
  })

  it('goes on serving after a client breaks off the body of its request', async () => {
    let received = new Promise<ServerResponse>(resolve => {
      server.once('request', (_request, response) => {
        resolve(response)
      })
    })
    let client = request({
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': TOKEN,
        'content-length': 64,
      },
      host: '127.0.0.1',
      method: 'POST',
      path: '/run',
      agent: false,
      port,
    })
    client.on('error', () => {})
    client.write('{"paths":')
    let response = await received
    let closed = new Promise(resolve => {
      response.once('close', resolve)
    })
    client.destroy()
    await closed
    await new Promise(resolve => {
      setImmediate(resolve)
    })

    expect(routes.run).not.toHaveBeenCalled()
    await expect(call('/')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
  })

  it('ignores an error of a response, such as a write after its end', async () => {
    routes.events.mockImplementation(response => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(': bye\n\n')
      response.write('event: state\ndata: {}\n\n')
    })
    let response = await fetch(`http://127.0.0.1:${port}/events`)

    await expect(response.text()).resolves.toBe(': bye\n\n')

    await new Promise(resolve => {
      setImmediate(resolve)
    })

    await expect(call('/')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
  })

  it('ignores an error of the server', async () => {
    expect(() =>
      server.emit('error', new Error('listen EADDRINUSE')),
    ).not.toThrow()
    await expect(call('/')).resolves.toStrictEqual(
      createAnswer(200, 'text/html', PAGE),
    )
  })
})
