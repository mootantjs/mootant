import type { Mock } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

import type { EventHub, HubEvent } from '../../../cli/ui/create-event-hub'

import { createEventHub } from '../../../cli/ui/create-event-hub'

/**
 * Event that tells the pages the state of the server.
 */
const STATE: HubEvent = { data: { status: 'idle' }, name: 'state' }

/**
 * Event that tells the pages a new report came.
 */
const REPORT: HubEvent = { data: { report: 2 }, name: 'report' }

/**
 * Text of the event that tells the pages a new report came.
 */
const REPORT_TEXT = 'event: report\ndata: {"report":2}\n\n'

/**
 * Response to a request for the events, with spies of what the hub calls.
 */
interface FakeResponse extends EventEmitter {
  /**
   * Records the status and the headers the hub sends.
   */
  writeHead: Mock<(status: number, headers: Record<string, string>) => void>

  /**
   * Records each text the hub writes.
   */
  write: Mock<(text: string) => boolean>

  /**
   * Whether the response ended, so that nothing more can be written to it.
   */
  writableEnded: boolean

  /**
   * Records that the hub ended the response.
   */
  end: Mock<() => void>

  /**
   * Whether the connection of the response broke.
   */
  destroyed: boolean
}

/**
 * Creates the response of a page that stays open until the test changes it.
 *
 * @returns Event emitter with the fields and spies of a response.
 */
function createResponse(): FakeResponse {
  // eslint-disable-next-line unicorn/prefer-event-target -- A ServerResponse is an EventEmitter.
  return Object.assign(new EventEmitter(), {
    writeHead:
      vi.fn<(status: number, headers: Record<string, string>) => void>(),
    write: vi.fn<(text: string) => boolean>(() => true),
    end: vi.fn<() => void>(),
    writableEnded: false,
    destroyed: false,
  })
}

/**
 * Adds a page to a hub, then forgets what the hub wrote to it so far, so that a
 * test reads only the later writes.
 *
 * @param hub - Hub the page follows.
 * @returns Response of the page.
 */
function addPage(hub: EventHub): FakeResponse {
  let response = createResponse()
  hub.add(response as never, [STATE])
  response.write.mockClear()
  return response
}

describe('createEventHub', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('opens an event stream with the events the page gets first', () => {
    let hub = createEventHub()
    let response = createResponse()
    hub.add(response as never, [
      STATE,
      {
        data: { event: { message: 'two\nlines', kind: 'note' }, time: 40 },
        name: 'run',
      },
    ])

    expect(response.writeHead).toHaveBeenCalledExactlyOnceWith(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    })
    expect(response.write).toHaveBeenCalledExactlyOnceWith(
      [
        'event: state\ndata: {"status":"idle"}\n\n',
        'event: run\ndata: {"event":{"message":"two\\nlines","kind":"note"},"time":40}\n\n',
      ].join(''),
    )
    expect(response.writeHead.mock.invocationCallOrder[0]).toBeLessThan(
      response.write.mock.invocationCallOrder[0]!,
    )
    expect(response.end).not.toHaveBeenCalled()
  })

  it('sends each event to every page that is still there', () => {
    let hub = createEventHub()
    let first = addPage(hub)
    let second = addPage(hub)
    let gone = addPage(hub)
    gone.emit('close')
    hub.send(REPORT)

    expect(first.write).toHaveBeenCalledExactlyOnceWith(REPORT_TEXT)
    expect(second.write).toHaveBeenCalledExactlyOnceWith(REPORT_TEXT)
    expect(gone.write).not.toHaveBeenCalled()
  })

  it('writes nothing to a stream that ended or broke', () => {
    let hub = createEventHub()
    let ended = addPage(hub)
    let broken = addPage(hub)
    let open = addPage(hub)
    ended.writableEnded = true
    broken.destroyed = true
    hub.send(REPORT)
    vi.advanceTimersByTime(25_000)

    expect(ended.write).not.toHaveBeenCalled()
    expect(broken.write).not.toHaveBeenCalled()
    expect(open.write.mock.calls).toStrictEqual([[REPORT_TEXT], [':\n\n']])
  })

  it('ignores an error of a stream', () => {
    let hub = createEventHub()
    let response = addPage(hub)

    expect(() => response.emit('error', new Error('write EPIPE'))).not.toThrow()
  })

  it('keeps quiet streams open with a comment every 25 seconds without holding the process', () => {
    let interval = vi.spyOn(globalThis, 'setInterval')
    let hub = createEventHub()
    let first = addPage(hub)
    let second = addPage(hub)
    vi.advanceTimersByTime(24_999)

    expect(first.write).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(first.write).toHaveBeenCalledExactlyOnceWith(':\n\n')
    expect(second.write).toHaveBeenCalledExactlyOnceWith(':\n\n')

    vi.advanceTimersByTime(25_000)

    expect(first.write.mock.calls).toStrictEqual([[':\n\n'], [':\n\n']])
    expect(interval).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
      25_000,
    )
    let [result] = interval.mock.results
    expect((result!.value as NodeJS.Timeout).hasRef()).toBe(false)
  })

  it('ends every stream that is still there and the heartbeat once it closes', () => {
    let hub = createEventHub()
    let open = addPage(hub)
    let gone = addPage(hub)
    gone.emit('close')

    expect(vi.getTimerCount()).toBe(1)

    hub.close()

    expect(open.end).toHaveBeenCalledExactlyOnceWith()
    expect(gone.end).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)

    hub.send(REPORT)
    vi.advanceTimersByTime(25_000)

    expect(open.write).not.toHaveBeenCalled()
  })

  it('ends a stream at once after it closed', () => {
    let hub = createEventHub()
    hub.close()
    let late = createResponse()
    hub.add(late as never, [STATE])

    expect(late.end).toHaveBeenCalledExactlyOnceWith()
    expect(late.writeHead).not.toHaveBeenCalled()
    expect(late.write).not.toHaveBeenCalled()

    hub.send(REPORT)

    expect(late.write).not.toHaveBeenCalled()
  })
})
