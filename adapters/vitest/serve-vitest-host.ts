import type {
  HostMessage,
  HostRequest,
  HostSession,
  HostAnswer,
  HostStart,
  ReadLists,
  HostCall,
} from './types/vitest-host'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { BatchSession } from '../../types/adapter/adapter-session'
import type { BatchResult } from '../../types/adapter/batch-result'

import { startVitestSession } from './start-vitest-session'
import { createListWriter } from './create-list-writer'
import { mapReadLists } from './map-read-lists'

/**
 * Signals that a terminal or a process manager may send this process along with
 * mootant's, which decides what follows.
 */
const SIGNALS: NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM']

/**
 * Milliseconds this process gets to end by itself once its session closed,
 * before it is ended anyway. More than the command line of mootant waits
 * (`ensureExit`), which then tells the user that something is left open.
 */
const END_LIMIT = 15_000

/**
 * The same after a start that failed: enough for what was printed to get
 * through.
 */
const FAILURE_LIMIT = 200

/**
 * Serves one Vitest session (`startVitestSession`) to the process that forked
 * this one (`startVitestHost`), over the channel between the two: starts the
 * session, calls its methods, and hands on the callbacks of its context. The
 * project's configuration, plugins and global setup run in this process alone.
 *
 * Signals are ignored, as mootant's process stops the workers of an interrupted
 * run and closes the session. When that process is gone, this one stops the
 * workers and ends.
 *
 * Once the session closed, the process ends by itself as soon as nothing runs
 * in it, as plain Vitest does, so what a global teardown started without
 * waiting for it can finish; when something keeps it running, a time limit ends
 * it. After a start that failed it ends at once, as plain Vitest does too.
 */
export function serveVitestHost(): void {
  let interruption = new AbortController()
  let writer = createListWriter()
  let context: AdapterContext
  let session: BatchSession
  /**
   * Sends a message to mootant's process. An error means that it is gone, which
   * `disconnect` tells.
   *
   * @param message - Message to send.
   * @returns Resolves when the message is on its way.
   */
  function send(message: HostMessage): Promise<void> {
    return new Promise(resolve => {
      process.send!(message, () => {
        resolve()
      })
    })
  }
  /**
   * Stops the workers and ends this process.
   */
  function abandon(): void {
    interruption.abort()
    // eslint-disable-next-line unicorn/no-process-exit -- Mootant's process is gone, and the project may hold this one.
    process.exit()
  }
  /**
   * Starts the session.
   *
   * @param request - Context and options of the session.
   * @returns Facts of the session.
   */
  async function start(request: HostStart): Promise<{ value: HostSession }> {
    let { callbacks, options } = request
    context = {
      ...request.context,
      ...(callbacks.onOutput && {
        onOutput: (text, file) => {
          void send({ kind: 'output', text, file })
        },
      }),
      ...(callbacks.onUnitEnd && {
        onUnitEnd: end => {
          void send({ kind: 'unit-end', end })
        },
      }),
      signal: interruption.signal,
    }
    session = await startVitestSession(context, options)
    let { diagnostics, version, workers } = session
    return { value: { diagnostics, version, workers } }
  }
  /**
   * Calls a method of the session.
   *
   * @param request - Method and its argument.
   * @returns What the method gives, with the lists of files written.
   */
  async function call(
    request: HostCall,
  ): Promise<Pick<HostAnswer, 'paths' | 'value'>> {
    let { method, files, value, id } = request
    context.files = files ?? context.files
    /**
     * Sends the facts of a unit as it ends, also when nobody takes them: its
     * lists of files cross with them, and those of all units in the one answer
     * may be longer than a string of Node.js can be.
     *
     * @param facts - Facts of an isolated unit, or the part of the result of a
     *   batch run that tells of a unit.
     */
    function sendFacts(facts: IsolatedFacts | BatchResult): void {
      void send({
        facts: mapReadLists(
          'tries' in facts ? facts : { units: [facts] },
          writer.write,
        ),
        paths: writer.takePaths(),
        kind: 'unit-facts',
        id,
      })
    }
    let result = await session[method]!(value as never, sendFacts)
    return (
        method === 'dryRun' || method === 'runIsolated' || method === 'runBatch'
      ) ?
        {
          value: mapReadLists(result as ReadLists<string[]>, writer.write),
          paths: writer.takePaths(),
        }
      : { value: result }
  }
  /**
   * Answers a request, then lets the process end when it was the last one: a
   * close, or a start that failed.
   *
   * @param request - Request to answer.
   */
  async function answer(request: HostStart | HostCall): Promise<void> {
    let { id } = request
    let starts = request.kind === 'start'
    let last = request.kind === 'call' && request.method === 'close'
    try {
      let given = await (request.kind === 'start' ?
        start(request)
      : call(request))
      await send({ kind: 'answer', ...given, id })
    } catch (error) {
      last ||= starts
      let { message, stack } =
        error instanceof Error ? error : new Error(String(error))
      await send({ kind: 'failure', message, stack, id })
    }
    if (last) {
      process.off('disconnect', abandon)
      process.disconnect!()
      let limit = starts ? FAILURE_LIMIT : END_LIMIT
      setTimeout(() => {
        // eslint-disable-next-line unicorn/no-process-exit -- Reached only when the project keeps the process running.
        process.exit()
      }, limit).unref()
    }
  }
  for (let signal of SIGNALS) {
    process.on(signal, () => {})
  }
  process.once('disconnect', abandon)
  process.on('message', (request: HostRequest) => {
    if (request.kind === 'interrupt') {
      interruption.abort()
    } else {
      void answer(request)
    }
  })
}
