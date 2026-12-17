import type { MockInstance, Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import type { HtmlReport } from '../../../types/report/html-report'
import type { RunOutcome } from '../../../types/cli/run-outcome'
import type { EventHub } from '../../../cli/ui/create-event-hub'
import type { RunResult } from '../../../types/run/run-result'
import type { RunOptions } from '../../../cli/parse-arguments'
import type { RunScope } from '../../../types/cli/run-scope'
import type { LiveRun } from '../../../types/cli/live-run'

import { unpackRunReport } from '../../../cli/html/client/unpack-run-report'
import { listenOnFreePort } from '../../../cli/ui/listen-on-free-port'
import { buildPageReport } from '../../../cli/html/build-page-report'
import { readCommandPaths } from '../../../cli/ui/read-command-paths'
import { createHtmlReport } from '../../helpers/create-html-report'
import { formatCommand } from '../../../cli/report/format-command'
import { createRunResult } from '../../helpers/create-run-result'
import { createEventHub } from '../../../cli/ui/create-event-hub'
import { createUiServer } from '../../../cli/ui/create-ui-server'
import { mergeRunResult } from '../../../cli/ui/merge-run-result'
import { formatUiPage } from '../../../cli/html/format-ui-page'
import { openBrowser } from '../../../cli/ui/open-browser'
import { startUi } from '../../../cli/ui/start-ui'

vi.mock(import('../../../cli/ui/listen-on-free-port'), () => ({
  listenOnFreePort: vi.fn<typeof listenOnFreePort>(),
}))

vi.mock(import('../../../cli/ui/open-browser'), () => ({
  openBrowser: vi.fn<typeof openBrowser>(),
}))

vi.mock(import('../../../cli/html/format-ui-page'), () => ({
  formatUiPage: vi.fn<typeof formatUiPage>(),
}))

vi.mock(import('../../../cli/ui/create-ui-server'), () => ({
  createUiServer: vi.fn<typeof createUiServer>(),
}))

vi.mock(import('../../../cli/ui/create-event-hub'), () => ({
  createEventHub: vi.fn<typeof createEventHub>(),
}))

vi.mock(import('../../../cli/html/build-page-report'), () => ({
  buildPageReport: vi.fn<typeof buildPageReport>(),
}))

vi.mock(import('../../../cli/ui/merge-run-result'), () => ({
  mergeRunResult: vi.fn<typeof mergeRunResult>(),
}))

vi.mock(import('../../../cli/ui/read-command-paths'), () => ({
  readCommandPaths: vi.fn<typeof readCommandPaths>(),
}))

/**
 * Signals that end a session, in the order the session listens to them.
 */
const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM']

/**
 * Options of `mootant run src --ui`.
 */
const OPTIONS: RunOptions = {
  paths: ['src'],
  verbose: false,
  format: 'text',
  mutantIds: [],
  all: false,
  ui: true,
}

/**
 * Command lines of the page reports of `mootant run src --ui`.
 */
const META = { command: 'mootant run src --ui', recheck: 'mootant run src' }

/**
 * Session of `mootant run --ui` under test.
 */
interface Session {
  /**
   * Function the session runs the mutants with.
   */
  run: Mock<(scope: RunScope, live: LiveRun) => Promise<RunOutcome>>

  /**
   * Promise of the session, which settles once it ended.
   */
  done: Promise<void>

  /**
   * Result the session listed before its server listened.
   */
  listing: RunResult

  /**
   * Runs the session started, in order.
   */
  runs: StartedRun[]

  /**
   * Routes the session gave its server.
   */
  routes: UiRoutes
}

/**
 * Run of a session, which the test ends.
 */
interface StartedRun {
  /**
   * Ends the run.
   *
   * @param outcome - How the run ended.
   */
  resolve(outcome: RunOutcome): void

  /**
   * What the run got to run besides the options of the command line.
   */
  scope: RunScope

  /**
   * Controller and listener of events that the run got.
   */
  live: LiveRun
}

/**
 * What the server of a session serves.
 */
type UiRoutes = Parameters<typeof createUiServer>[0]

/**
 * Tells whether a promise is still pending once the queued callbacks ran.
 *
 * @param promise - Promise to look at.
 * @returns True while it neither resolved nor rejected.
 */
async function isPending(promise: Promise<unknown>): Promise<boolean> {
  let pending = Symbol('pending')
  let later = new Promise(resolve => {
    setImmediate(resolve, pending)
  })
  return (await Promise.race([promise, later])) === pending
}

/**
 * Ends a run with a result.
 *
 * @param run - Run to end.
 * @returns Result the run ended with.
 */
async function endWithResult(run: StartedRun): Promise<RunResult> {
  let result = createRunResult()
  run.resolve({ kind: 'done', result })
  await settle()
  return result
}

/**
 * Tells the page report built last.
 *
 * @returns Data of the report.
 */
function getLastReport(): HtmlReport {
  return vi.mocked(buildPageReport).mock.results.at(-1)!.value as HtmlReport
}

/**
 * Lets the callbacks of settled promises run, in which the runs of a session
 * end.
 */
async function settle(): Promise<void> {
  await new Promise(resolve => {
    setImmediate(resolve)
  })
}

describe('startUi', () => {
  let server: { closeAllConnections: Mock<() => void>; close: Mock<() => void> }
  let listeners: [event: string | symbol, listener: () => void][]
  let consoleErrorSpy: MockInstance<typeof console.error>
  let hub: { [Key in keyof EventHub]: Mock<EventHub[Key]> }
  let off: MockInstance<typeof process.off>
  let on: MockInstance<typeof process.on>

  /**
   * Starts a session whose runs the test ends, and waits until it listens to
   * the signals.
   *
   * @param setup - What differs in the session.
   * @param setup.options - Options that differ from those of `mootant run src
   *   --ui`.
   * @param setup.listing - Fields of the listing that differ from
   *   `createRunResult`.
   * @returns The function that runs the mutants, its runs so far, the listed
   *   result as the session takes it, without a threshold, the routes of the
   *   server and the promise of the session.
   */
  async function startSession(
    setup: { options?: Partial<RunOptions>; listing?: Partial<RunResult> } = {},
  ): Promise<Session> {
    let runs: StartedRun[] = []
    let { listing: fields, options } = setup
    let listing = { ...createRunResult(), ...fields }
    let run = vi.fn((scope: RunScope, live: LiveRun) => {
      let outcome = Promise.withResolvers<RunOutcome>()
      runs.push({ resolve: outcome.resolve, scope, live })
      return outcome.promise
    })
    let done = startUi(
      { ...OPTIONS, ...options },
      () => Promise.resolve(listing),
      run,
    )
    await vi.waitUntil(() => listeners.length > 0)
    return {
      routes: vi.mocked(createUiServer).mock.calls[0]![0],
      listing: { ...listing, threshold: null },
      runs,
      done,
      run,
    }
  }

  beforeEach(() => {
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('CI', '')
    hub = {
      close: vi.fn<EventHub['close']>(),
      send: vi.fn<EventHub['send']>(),
      add: vi.fn<EventHub['add']>(),
    }
    server = {
      closeAllConnections: vi.fn<() => void>(),
      close: vi.fn<() => void>(),
    }
    vi.mocked(createEventHub).mockReturnValue(hub)
    vi.mocked(createUiServer).mockReturnValue(server as never)
    vi.mocked(listenOnFreePort).mockResolvedValue(4173)
    vi.mocked(readCommandPaths).mockResolvedValue([path.resolve('src')])
    vi.mocked(buildPageReport).mockImplementation(() => createHtmlReport())
    vi.mocked(mergeRunResult).mockImplementation((_session, run) => ({
      ...run,
    }))
    vi.mocked(formatUiPage).mockImplementation(
      (_report, data) => `<page ${data.report}>`,
    )
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    listeners = []
    on = vi.spyOn(process, 'on').mockImplementation((event, listener) => {
      listeners.push([event, listener])
      return process
    })
    off = vi.spyOn(process, 'off').mockReturnValue(process)
  })

  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('prints the address of the page and opens it in the browser', async () => {
    await startSession()

    expect(listenOnFreePort).toHaveBeenCalledExactlyOnceWith(server)
    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'ui: http://127.0.0.1:4173/',
    )
    expect(openBrowser).toHaveBeenCalledExactlyOnceWith(
      'http://127.0.0.1:4173/',
    )
  })

  it('prints the address but opens no browser in CI', async () => {
    vi.stubEnv('CI', 'true')

    await startSession()

    expect(consoleErrorSpy).toHaveBeenCalledExactlyOnceWith(
      'ui: http://127.0.0.1:4173/',
    )
    expect(openBrowser).not.toHaveBeenCalled()
  })

  it('rejects with the error of a list that fails before it serves anything', async () => {
    let error = new Error('No file matches "nope".')
    let run = vi.fn<(scope: RunScope, live: LiveRun) => Promise<RunOutcome>>()

    await expect(
      startUi(OPTIONS, () => Promise.reject(error), run),
    ).rejects.toBe(error)
    expect(createEventHub).not.toHaveBeenCalled()
    expect(createUiServer).not.toHaveBeenCalled()
    expect(listenOnFreePort).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it('rejects with the error of a server that cannot listen and closes nothing but the hub', async () => {
    let error = new Error('listen EPERM: operation not permitted 127.0.0.1')
    vi.mocked(listenOnFreePort).mockRejectedValue(error)
    let run = vi.fn<(scope: RunScope, live: LiveRun) => Promise<RunOutcome>>()

    await expect(
      startUi(OPTIONS, () => Promise.resolve(createRunResult()), run),
    ).rejects.toBe(error)
    expect(hub.close).toHaveBeenCalledExactlyOnceWith()
    expect(server.close).not.toHaveBeenCalled()
    expect(server.closeAllConnections).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
    expect(on).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it.each([
    { options: {}, meta: META },
    {
      meta: {
        command: 'mootant run src --since main --html --ui',
        recheck: 'mootant run src',
      },
      options: { since: 'main', html: true },
    },
    {
      meta: {
        command: 'mootant run src --mutant survived0001 --ui',
        recheck: 'mootant run src',
      },
      options: { mutantIds: ['survived0001'] },
    },
  ])(
    'serves the files it listed with the command lines $meta.command and runs nothing on its own',
    async ({ options, meta }) => {
      let session = await startSession({ options })

      expect(buildPageReport).toHaveBeenCalledExactlyOnceWith(
        session.listing,
        meta,
      )
      expect(session.run).not.toHaveBeenCalled()
      expect(hub.send).not.toHaveBeenCalled()
      expect(session.routes.report()).toBe(
        JSON.stringify(unpackRunReport(getLastReport())),
      )
    },
  )

  it('builds the page of each report once, with the command line and the token of the session', async () => {
    let session = await startSession({ options: { since: 'main' } })
    let { token } = session.routes
    let listed = getLastReport()

    expect(session.routes.page()).toBe('<page 0>')
    expect(session.routes.page()).toBe('<page 0>')

    session.routes.run({})
    await endWithResult(session.runs[0]!)

    expect(session.routes.page()).toBe('<page 1>')
    expect(session.routes.page()).toBe('<page 1>')
    expect(vi.mocked(formatUiPage).mock.calls).toStrictEqual([
      [listed, { command: 'mootant run src --since main', report: 0, token }],
      [
        getLastReport(),
        { command: 'mootant run src --since main', report: 1, token },
      ],
    ])
    expect(session.routes.token).toMatch(/^[\da-f]{64}$/u)
  })

  it('takes the result of a run of the whole scope in place of the session', async () => {
    let session = await startSession()

    expect(session.routes.run({})).toStrictEqual({ message: null, status: 202 })

    let result = await endWithResult(session.runs[0]!)

    expect(mergeRunResult).not.toHaveBeenCalled()
    expect(buildPageReport).toHaveBeenLastCalledWith(result, META)
    expect(session.routes.report()).toBe(
      JSON.stringify(unpackRunReport(getLastReport())),
    )
  })

  it.each([
    {
      scope: {
        paths: [path.relative(process.cwd(), '/repo/src')],
        mutantIds: [],
      },
      targets: [
        path.resolve(process.cwd(), path.relative(process.cwd(), '/repo/src')),
      ],
      body: { paths: ['src'] },
      options: {},
    },
    {
      targets: [
        path.resolve(
          process.cwd(),
          path.relative(process.cwd(), '/repo/src/cart.ts'),
        ),
      ],
      scope: {
        paths: [path.relative(process.cwd(), '/repo/src/cart.ts')],
        mutantIds: [],
      },
      options: { mutantIds: ['survived0001'] },
      body: { paths: ['src/cart.ts'] },
    },
    {
      scope: { mutantIds: ['survived0001'], since: undefined },
      body: { mutantIds: ['survived0001'] },
      targets: null,
      options: {},
    },
    {
      options: { mutantIds: ['survived0001'] },
      targets: null,
      scope: {},
      body: {},
    },
  ])(
    'merges the result of a run of $body into the session with the targets $targets',
    async ({ options, targets, scope, body }) => {
      let session = await startSession({ options })

      expect(session.routes.run(body)).toStrictEqual({
        message: null,
        status: 202,
      })
      expect(session.runs.map(run => run.scope)).toStrictEqual([scope])

      let result = await endWithResult(session.runs[0]!)
      let merged = vi.mocked(mergeRunResult).mock.results[0]!.value as RunResult

      expect(mergeRunResult).toHaveBeenCalledExactlyOnceWith(
        session.listing,
        result,
        targets,
      )
      expect(buildPageReport).toHaveBeenLastCalledWith(merged, {
        ...META,
        command: `${formatCommand('run', { ...OPTIONS, ...options })} --ui`,
      })
    },
  )

  it('resolves what the page asks against the files of the session and the paths of the command line', async () => {
    vi.mocked(readCommandPaths).mockResolvedValue([path.resolve('lib/cart.ts')])
    let session = await startSession({
      options: { paths: [] },
      listing: { files: [] },
    })

    expect(readCommandPaths).toHaveBeenCalledExactlyOnceWith(
      { ...OPTIONS, paths: [] },
      process.cwd(),
    )
    expect(session.routes.run({ paths: ['src'] })).toStrictEqual({
      message: '"src" is not a file or folder of the report.',
      status: 400,
    })

    session.routes.run({})
    let result = await endWithResult(session.runs[0]!)
    result.files[0]!.absolute = path.resolve('lib/cart.ts')
    result.files[0]!.file = 'lib/cart.ts'

    expect(session.routes.run({ paths: ['lib'] })).toStrictEqual({
      message: null,
      status: 202,
    })
    expect(session.runs[1]!.scope).toStrictEqual({
      paths: ['lib/cart.ts'],
      mutantIds: [],
    })
  })

  it('shows no threshold until a run ends with a result, since a listing without verdicts would pass it', async () => {
    let session = await startSession({
      options: { threshold: 80 },
      listing: { threshold: 80 },
    })
    let meta = { ...META, command: 'mootant run src --threshold 80 --ui' }

    expect(buildPageReport).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threshold: null }),
      meta,
    )

    session.routes.run({})
    let result = await endWithResult(session.runs[0]!)

    expect(buildPageReport).toHaveBeenLastCalledWith(result, meta)
  })

  it.each([
    { message: 'The request must be a JSON object.', body: [] },
    {
      message: 'The request has an unknown field "tests".',
      body: { tests: ['cart'] },
    },
    {
      message: '"lib" is not a file or folder of the report.',
      body: { paths: ['lib'] },
    },
    {
      message: '"nope" is not a mutant of the report.',
      body: { mutantIds: ['nope'] },
    },
  ])(
    'refuses to run $body with 400 and the reason',
    async ({ message, body }) => {
      let session = await startSession()

      expect(session.routes.run(body)).toStrictEqual({ status: 400, message })
      expect(session.run).not.toHaveBeenCalled()
    },
  )

  it('starts a run with its command line and refuses a second one while it goes', async () => {
    let session = await startSession({ options: { since: 'main' } })
    session.routes.run({ paths: ['src/cart.ts'] })

    expect(hub.send).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        command: `mootant run ${path.relative(process.cwd(), '/repo/src/cart.ts')} --since main`,
        status: 'running',
        run: 1,
      }) as unknown,
      name: 'state',
    })
    expect(session.routes.run({})).toStrictEqual({
      message: 'A run is going; stop it first.',
      status: 409,
    })
    expect(session.runs).toHaveLength(1)
  })

  it.each<RunOutcome>([
    { kind: 'stopped' },
    { message: 'Tests fail without mutants; fix them first.', kind: 'failed' },
  ])('keeps the session after a run that ended as $kind', async outcome => {
    let session = await startSession()
    let listed = getLastReport()
    session.routes.run({})
    session.runs[0]!.resolve(outcome)
    await settle()

    expect(buildPageReport).toHaveBeenCalledExactlyOnceWith(
      session.listing,
      META,
    )
    expect(mergeRunResult).not.toHaveBeenCalled()
    expect(session.routes.page()).toBe('<page 0>')
    expect(session.routes.report()).toBe(
      JSON.stringify(unpackRunReport(listed)),
    )
  })

  it('stops the run that goes and refuses to stop when none goes', async () => {
    let session = await startSession()

    expect(session.routes.stop()).toStrictEqual({
      message: 'No run is going.',
      status: 409,
    })

    session.routes.run({})
    let { signal } = session.runs[0]!.live.controller

    expect(session.routes.stop()).toStrictEqual({ message: null, status: 202 })
    expect(signal.aborted).toBe(true)
    expect(hub.send).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ status: 'stopping' }) as unknown,
      name: 'state',
    })
  })

  it('hands the event stream of a page to the hub with the state and the events of the run that goes', async () => {
    let session = await startSession()
    session.routes.run({})
    session.runs[0]!.live.onProgress({
      message: 'Vitest found 2 test files.',
      kind: 'note',
    })
    let response = {} as never
    session.routes.events(response)

    expect(hub.add).toHaveBeenCalledExactlyOnceWith(response, [
      {
        data: expect.objectContaining({ status: 'running', run: 1 }) as unknown,
        name: 'state',
      },
      {
        data: {
          event: { message: 'Vitest found 2 test files.', kind: 'note' },
          time: expect.any(Number) as unknown,
          run: 1,
        },
        name: 'run',
      },
    ])
  })

  it('listens to SIGHUP, SIGINT and SIGTERM with one listener', async () => {
    await startSession()
    let [, close] = listeners[0]!

    expect(listeners).toStrictEqual(SIGNALS.map(signal => [signal, close]))
  })

  it.each(SIGNALS)(
    'closes the hub, the server and its connections on %s and ends once the run that goes settled',
    async signal => {
      let session = await startSession()
      session.routes.run({})
      let [, close] = listeners.find(([event]) => event === signal)!
      close()

      expect(hub.close).toHaveBeenCalledExactlyOnceWith()
      expect(server.close).toHaveBeenCalledExactlyOnceWith()
      expect(server.closeAllConnections).toHaveBeenCalledExactlyOnceWith()
      expect(off.mock.calls).toStrictEqual(SIGNALS.map(name => [name, close]))
      await expect(isPending(session.done)).resolves.toBe(true)

      session.runs[0]!.resolve({ kind: 'stopped' })

      await expect(session.done).resolves.toBeUndefined()
    },
  )

  it('ends at once on a signal while no run goes', async () => {
    let session = await startSession()
    let [, close] = listeners[1]!
    close()

    await expect(session.done).resolves.toBeUndefined()
    expect(hub.close).toHaveBeenCalledExactlyOnceWith()
    expect(server.close).toHaveBeenCalledExactlyOnceWith()
  })
})
