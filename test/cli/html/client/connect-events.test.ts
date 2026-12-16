// @vitest-environment happy-dom
import type { Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import type { LiveRunEvent } from '../../../../types/html/live-run-event'
import type { LiveState } from '../../../../types/html/live-state'

import { connectEvents } from '../../../../cli/html/client/connect-events'

/**
 * Handlers of the events that only note their calls.
 */
interface Handlers {
  /**
   * Takes the number of another report.
   */
  report: Mock<(data: { report: number }) => void>

  /**
   * Takes an event of the run that goes.
   */
  run: Mock<(data: LiveRunEvent) => void>

  /**
   * Takes the state of the server.
   */
  state: Mock<(data: LiveState) => void>

  /**
   * Takes a lost connection.
   */
  lost: Mock<() => void>
}

/**
 * Event sources the code under test opened, in order.
 */
let sources: FakeEventSource[] = []

/**
 * Stand-in for the `EventSource` of the browser that keeps its address and the
 * listener of each event.
 */
class FakeEventSource {
  /**
   * Listener of each event, by its name.
   */
  public readonly listeners = new Map<string, (event: Event) => void>()

  /**
   * Stops the events.
   */
  public readonly close = vi.fn<() => void>()

  /**
   * Address the events come from.
   */
  public readonly url: string

  /**
   * Opens a source and adds it to `sources`.
   *
   * @param url - Address the events come from.
   */
  public constructor(url: string) {
    this.url = url
    sources.push(this)
  }

  /**
   * Keeps the listener of an event.
   *
   * @param name - Event the listener takes, such as `state`.
   * @param listener - Function that takes the event.
   */
  public addEventListener(
    name: string,
    listener: (event: Event) => void,
  ): void {
    this.listeners.set(name, listener)
  }
}

/**
 * Starts following the events with handlers that only note their calls.
 *
 * @returns The handlers, the source the events come through and the function
 *   that stops following them.
 */
function connect(): {
  source: FakeEventSource
  handlers: Handlers
  stop(): void
} {
  let handlers = {
    report: vi.fn<(data: { report: number }) => void>(),
    run: vi.fn<(data: LiveRunEvent) => void>(),
    state: vi.fn<(data: LiveState) => void>(),
    lost: vi.fn<() => void>(),
  }
  let stop = connectEvents(globalThis, handlers)
  return { source: sources.at(-1)!, handlers, stop }
}

/**
 * Counts the calls of each handler.
 *
 * @param handlers - Handlers of the events.
 * @returns Calls by the name of the handler.
 */
function countCalls(handlers: Handlers): Record<keyof Handlers, number> {
  return {
    report: handlers.report.mock.calls.length,
    state: handlers.state.mock.calls.length,
    lost: handlers.lost.mock.calls.length,
    run: handlers.run.mock.calls.length,
  }
}

describe('connectEvents', () => {
  beforeEach(() => {
    sources = []
    vi.stubGlobal('EventSource', FakeEventSource)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('follows the state, the run events, the reports and the errors of the events address', () => {
    let { handlers, source } = connect()

    expect(sources).toStrictEqual([source])
    expect(source.url).toBe('/events')
    expect([...source.listeners.keys()].toSorted()).toStrictEqual([
      'error',
      'report',
      'run',
      'state',
    ])
    expect(countCalls(handlers)).toStrictEqual({
      report: 0,
      state: 0,
      lost: 0,
      run: 0,
    })
    expect(source.close).not.toHaveBeenCalled()
  })

  it('passes the parsed data of a state event to its handler alone', () => {
    let { handlers, source } = connect()
    let state: LiveState = {
      command: 'mootant run src',
      status: 'running',
      outcome: null,
      message: null,
      elapsed: 1200,
      report: 1,
      run: 2,
    }
    source.listeners.get('state')!(
      new MessageEvent('state', { data: JSON.stringify(state) }),
    )

    expect(handlers.state).toHaveBeenCalledExactlyOnceWith(state)
    expect(countCalls(handlers)).toStrictEqual({
      report: 0,
      state: 1,
      lost: 0,
      run: 0,
    })
  })

  it('passes the parsed data of a run event to its handler alone', () => {
    let { handlers, source } = connect()
    let entry: LiveRunEvent = {
      event: { kind: 'dry-start', files: 3 },
      time: 350,
      run: 2,
    }
    source.listeners.get('run')!(
      new MessageEvent('run', { data: JSON.stringify(entry) }),
    )

    expect(handlers.run).toHaveBeenCalledExactlyOnceWith(entry)
    expect(countCalls(handlers)).toStrictEqual({
      report: 0,
      state: 0,
      lost: 0,
      run: 1,
    })
  })

  it('passes the parsed data of a report event to its handler alone', () => {
    let { handlers, source } = connect()
    source.listeners.get('report')!(
      new MessageEvent('report', { data: '{"report":3}' }),
    )

    expect(handlers.report).toHaveBeenCalledExactlyOnceWith({ report: 3 })
    expect(countCalls(handlers)).toStrictEqual({
      report: 1,
      state: 0,
      lost: 0,
      run: 0,
    })
  })

  it('notes a lost connection on the built-in error event', () => {
    let { handlers, source } = connect()
    source.listeners.get('error')!(new Event('error'))

    expect(handlers.lost).toHaveBeenCalledExactlyOnceWith()
    expect(countCalls(handlers)).toStrictEqual({
      report: 0,
      state: 0,
      lost: 1,
      run: 0,
    })
    expect(source.close).not.toHaveBeenCalled()
  })

  it('closes its own source once it stops following the events', () => {
    let first = connect()
    let second = connect()
    first.stop()

    expect(first.source.close).toHaveBeenCalledExactlyOnceWith()
    expect(second.source.close).not.toHaveBeenCalled()
  })
})
