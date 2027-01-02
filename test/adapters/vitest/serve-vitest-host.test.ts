import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { setImmediate } from 'node:timers/promises'
import { EventEmitter } from 'node:events'

import type {
  HostMessage,
  HostRequest,
  HostStart,
} from '../../../adapters/vitest/types/vitest-host'
import type { BatchSession } from '../../../types/adapter/adapter-session'
import type { SwitchedFile } from '../../../types/adapter/switched-file'

import { startVitestSession } from '../../../adapters/vitest/start-vitest-session'
import { serveVitestHost } from '../../../adapters/vitest/serve-vitest-host'

vi.mock(import('../../../adapters/vitest/start-vitest-session'), () => ({
  startVitestSession: vi.fn(),
}))

/**
 * Start of a session.
 */
const START: HostStart = {
  context: {
    workDirectory: '/project/work',
    root: '/project',
    concurrency: 2,
    files: [],
  },
  callbacks: { onUnitEnd: false, onOutput: false },
  options: { config: 'vitest.unit.ts' },
  kind: 'start',
  id: 1,
}

/**
 * Process that serves the session, in place of the process of the test.
 */
// eslint-disable-next-line unicorn/prefer-event-target -- A process is an emitter.
class HostProcess extends EventEmitter {
  /**
   * Closes the channel, which tells this process so too.
   */
  public disconnect = vi.fn<() => void>(() => {
    this.emit('disconnect')
  })

  /**
   * Messages it sent.
   */
  public messages: HostMessage[] = []

  /**
   * Ends the process.
   */
  public exit = vi.fn<() => void>()

  /**
   * Notes a message.
   *
   * @param message - Message to send.
   * @param callback - Called once it is on its way.
   */
  public send(message: HostMessage, callback: () => void): void {
    this.messages.push(message)
    callback()
  }
}

describe('serveVitestHost', () => {
  let session: { [Key in keyof BatchSession]: ReturnType<typeof vi.fn> }
  let read = ['/project/a.ts', '/project/b.ts']
  let host: HostProcess

  /**
   * Sends a request and waits until all it starts at once is done.
   *
   * @param request - Request to send.
   * @returns The answer.
   */
  async function ask(
    request: Exclude<HostRequest, { kind: 'interrupt' }>,
  ): Promise<HostMessage | undefined> {
    host.emit('message', request)
    await setImmediate()
    return host.messages.find(
      message =>
        message.kind !== 'unit-facts' &&
        'id' in message &&
        message.id === request.id,
    )
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    host = new HostProcess()
    vi.stubGlobal('process', host)
    session = {
      runBatch: vi.fn(
        (_plan: unknown, onUnitFacts?: (facts: unknown) => void) => {
          let facts = { inputs: [{ dependencies: read, unit: 0 }], tries: [] }
          onUnitFacts?.(facts)
          return Promise.resolve(facts)
        },
      ),
      runIsolated: vi.fn(
        (_plan: unknown, onUnitFacts?: (facts: unknown) => void) => {
          let facts = { inputs: { dependencies: read } }
          onUnitFacts?.(facts)
          return Promise.resolve({ units: [facts] })
        },
      ),
      dryRun: vi.fn(() => Promise.resolve({ files: [{ dependencies: read }] })),
      cacheInputs: vi.fn(() => Promise.resolve({ files: read })),
      close: vi.fn(() => Promise.resolve()),
      version: '5.0.4',
      diagnostics: [],
      workers: 2,
    } as never
    vi.mocked(startVitestSession)
      .mockReset()
      .mockResolvedValue(session as never)
    serveVitestHost()
  })

  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('starts the session, tells its facts and calls its methods', async () => {
    let files: SwitchedFile[] = [
      { file: '/project/src/a.ts', switched: 'b', original: 'a' },
    ]

    await expect(ask(START)).resolves.toStrictEqual({
      value: { version: '5.0.4', diagnostics: [], workers: 2 },
      kind: 'answer',
      id: 1,
    })

    let [context, options] = vi.mocked(startVitestSession).mock.lastCall!

    expect(options).toStrictEqual({ config: 'vitest.unit.ts' })
    expect(context).toStrictEqual({
      signal: expect.any(AbortSignal) as AbortSignal,
      workDirectory: '/project/work',
      root: '/project',
      concurrency: 2,
      files: [],
    })
    await expect(
      ask({ method: 'dryRun', value: 'request', kind: 'call', files, id: 2 }),
    ).resolves.toStrictEqual({
      value: { files: [{ dependencies: [0, 1] }] },
      kind: 'answer',
      paths: read,
      id: 2,
    })
    expect(session.dryRun).toHaveBeenCalledWith('request', expect.any(Function))
    expect(context.files).toBe(files)
    await expect(
      ask({ method: 'runIsolated', kind: 'call', id: 3 }),
    ).resolves.toStrictEqual({
      value: { units: [{ inputs: { dependencies: 0 } }] },
      kind: 'answer',
      paths: [],
      id: 3,
    })
    await expect(
      ask({ method: 'cacheInputs', kind: 'call', id: 4 }),
    ).resolves.toStrictEqual({
      value: { files: read },
      kind: 'answer',
      id: 4,
    })
    expect(context.files).toBe(files)
    expect(host.disconnect).not.toHaveBeenCalled()
  })

  it('sends the facts of each unit of an isolated run before its result, with their lists written, which may be too long for one message', async () => {
    await ask(START)
    await ask({
      method: 'runIsolated',
      value: { units: [] },
      kind: 'call',
      id: 2,
    })

    expect(session.runIsolated.mock.calls).toStrictEqual([
      [{ units: [] }, expect.any(Function)],
    ])
    expect(host.messages.slice(1)).toStrictEqual([
      {
        facts: {
          units: [{ inputs: { dependencies: [0, 1] } }],
        },
        kind: 'unit-facts',
        paths: read,
        id: 2,
      },
      {
        value: {
          units: [{ inputs: { dependencies: 0 } }],
        },
        kind: 'answer',
        paths: [],
        id: 2,
      },
    ])
  })

  it('sends the facts of each unit of a batch run before its result, with their lists written', async () => {
    await ask(START)
    await ask({
      value: { units: [] },
      method: 'runBatch',
      kind: 'call',
      id: 2,
    })

    expect(host.messages.slice(1)).toStrictEqual([
      {
        facts: { inputs: [{ dependencies: [0, 1], unit: 0 }], tries: [] },
        kind: 'unit-facts',
        paths: read,
        id: 2,
      },
      {
        value: { inputs: [{ dependencies: 0, unit: 0 }], tries: [] },
        kind: 'answer',
        paths: [],
        id: 2,
      },
    ])
  })

  it('hands on the callbacks the context has', async () => {
    await ask({
      ...START,
      callbacks: { onUnitEnd: true, onOutput: true },
    })
    let [context] = vi.mocked(startVitestSession).mock.lastCall!
    context.onOutput!('log', 'a.test.ts')
    context.onUnitEnd!()

    expect(host.messages.slice(1)).toStrictEqual([
      { file: 'a.test.ts', kind: 'output', text: 'log' },
      { kind: 'unit-end', end: undefined },
    ])
  })

  it('ignores the signals of the terminal and stops the workers once the run is interrupted', async () => {
    await ask(START)
    let [{ signal }] = vi.mocked(startVitestSession).mock.lastCall!
    for (let name of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
      expect(host.emit(name)).toBe(true)
    }

    expect(signal!.aborted).toBe(false)

    host.emit('message', { kind: 'interrupt' })

    expect(signal!.aborted).toBe(true)
    expect(host.exit).not.toHaveBeenCalled()
  })

  it('stops the workers and ends when the process of mootant is gone', async () => {
    await ask(START)
    host.emit('disconnect')

    expect(
      vi.mocked(startVitestSession).mock.lastCall![0].signal!.aborted,
    ).toBe(true)
    expect(host.exit).toHaveBeenCalledExactlyOnceWith()
  })

  it.each([
    {
      answer: { value: undefined, kind: 'answer', id: 2 },
      close: () => Promise.resolve(),
      name: 'closed',
    },
    {
      answer: expect.objectContaining({
        message: 'Port is busy.',
        kind: 'failure',
      }) as unknown,
      close: () => Promise.reject(new Error('Port is busy.')),
      name: 'failed to close',
    },
  ])(
    'leaves the channel once the session $name, and ends only after a time limit when something keeps it running',
    async ({ answer, close }) => {
      await ask(START)
      session.close.mockReturnValueOnce(close())

      await expect(
        ask({ method: 'close', kind: 'call', id: 2 }),
      ).resolves.toStrictEqual(answer)
      expect(host.disconnect).toHaveBeenCalledExactlyOnceWith()

      vi.advanceTimersByTime(14_999)

      expect(host.exit).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)

      expect(host.exit).toHaveBeenCalledExactlyOnceWith()
    },
  )

  it('keeps serving after a method that failed', async () => {
    await ask(START)
    session.dryRun.mockRejectedValueOnce(new Error('No worker.'))

    await expect(
      ask({ method: 'dryRun', kind: 'call', id: 2 }),
    ).resolves.toMatchObject({ message: 'No worker.', kind: 'failure', id: 2 })
    await expect(
      ask({ method: 'dryRun', kind: 'call', id: 3 }),
    ).resolves.toMatchObject({ kind: 'answer', id: 3 })
    expect(host.disconnect).not.toHaveBeenCalled()
  })

  it.each([
    { reason: new Error('No configuration.'), message: 'No configuration.' },
    { message: 'thrown text', reason: 'thrown text' },
  ])(
    'tells why the session did not start and ends soon: $message',
    async ({ message, reason }) => {
      vi.mocked(startVitestSession).mockReset().mockRejectedValueOnce(reason)

      await expect(ask(START)).resolves.toStrictEqual({
        stack: expect.stringContaining(message) as string,
        kind: 'failure',
        message,
        id: 1,
      })

      expect(host.disconnect).toHaveBeenCalledExactlyOnceWith()
      vi.advanceTimersByTime(199)

      expect(host.exit).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)

      expect(host.exit).toHaveBeenCalledExactlyOnceWith()
    },
  )
})
