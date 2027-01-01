import { setTimeout as sleep } from 'node:timers/promises'
import { fork } from 'node:child_process'

import type {
  HostMessage,
  HostRequest,
  HostSession,
  WrittenList,
  HostMethod,
  HostStart,
  ReadLists,
} from './types/vitest-host'
import type { VitestAdapterOptions } from './types/vitest-adapter-options'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { BatchSession } from '../../types/adapter/adapter-session'
import type { SwitchedFile } from '../../types/adapter/switched-file'

import { createListReader } from './create-list-reader'
import { waitForHostEnd } from './wait-for-host-end'
import { mapReadLists } from './map-read-lists'
import { getHostPath } from './get-host-path'

/**
 * Milliseconds to wait for the end of the host once it answered its last
 * request, as something that the project left open may keep it running.
 */
const END_GRACE = 300

/**
 * Milliseconds the session gets to start once the run is interrupted, before
 * the host is stopped, such as when a configuration never ends to load: less
 * than the command line gives the cleanup (`watchInterrupts`). A started
 * session has no such limit, as it may run a global setup, whose teardown must
 * not be cut.
 */
const START_LIMIT = 4000

/**
 * Most code units of the last output of Vitest that the error of a host that
 * ended too early holds.
 */
const OUTPUT_LIMIT = 4000

/**
 * Request that waits for its answer.
 */
interface Waiting {
  /**
   * Takes the final facts of a unit, as a result that tells of this unit alone,
   * if the core wants them.
   */
  onUnitFacts: ((facts: ReadLists<string[]>) => void) | undefined

  /**
   * Gives what the host answered.
   */
  resolve(value: unknown): void

  /**
   * Gives why there is no answer.
   */
  reject(error: Error): void
}

/**
 * Starts a Vitest session (`startVitestSession`) in a process of its own, the
 * host, and returns a session that hands every call to it. Vitest runs the
 * configuration, the plugins and the global setup of the project in its main
 * process: there they see and change the environment variables as in a run of
 * Vitest's command line, Node.js evaluates each of their modules anew, and
 * nothing of them reaches this process or another session.
 *
 * The host gets the arguments, the Node.js flags, the working directory and the
 * environment variables of this process, and stays in its process group, so a
 * terminal treats it and what a global setup starts as it does with plain
 * Vitest. What the project prints there is written to the standard streams of
 * this process as it comes. The switched files cross with the start and with
 * each dry run before which the core changed the list.
 *
 * Once the run is interrupted (`AdapterContext.signal`), the host stops its
 * workers, and a host whose session did not start in time is stopped. A host
 * that ends before its session closed rejects the running call and every later
 * one. When this process exits, the host is stopped; when it dies, the host
 * ends itself (`serveVitestHost`).
 *
 * @param context - Switched files, work directory, concurrency and root.
 * @param options - Options of the adapter.
 * @returns Session whose methods run in the host.
 * @throws {Error} When the session does not start, with the message of the
 *   host, or when the host cannot start or ends meanwhile.
 */
export async function startVitestHost(
  context: AdapterContext,
  options: VitestAdapterOptions,
): Promise<BatchSession> {
  let { parallelUnits, workDirectory, concurrency, signal, root } = context
  let host = fork(getHostPath(), process.argv.slice(2), {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let waiting = new Map<number, Waiting>()
  let readPaths = createListReader()
  let sent: readonly SwitchedFile[] = [...context.files]
  let started: HostSession | null = null
  let failure: string | null = null
  let output = ''
  let count = 0
  /**
   * Stops the host.
   */
  function stop(): void {
    host.kill('SIGKILL')
  }
  /**
   * Sends a request to the host, unless the host is gone.
   *
   * @param request - Request to send.
   */
  function send(request: HostRequest): void {
    if (host.connected) {
      host.send(request, () => {})
    }
  }
  /**
   * Waits for the end of the host, then rejects the requests that wait.
   */
  async function watch(): Promise<void> {
    let how = await waitForHostEnd(host)
    process.off('exit', stop)
    failure = `The Vitest process ${how} before the run was over; a configuration, a plugin or a global setup may have ended it.${output === '' ? '' : ` Its last output:\n${output}`}`
    for (let { reject } of waiting.values()) {
      reject(new Error(failure))
    }
    waiting.clear()
  }
  /**
   * Sends a request and waits for its answer.
   *
   * @param build - Builds the request with its number.
   * @param onUnitFacts - Takes the result of each unit meanwhile, if given.
   * @returns What the host answered.
   */
  function ask(
    build: (id: number) => HostRequest,
    onUnitFacts?: (facts: ReadLists<string[]>) => void,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (failure !== null) {
        reject(new Error(failure))
        return
      }
      count += 1
      waiting.set(count, { onUnitFacts, resolve, reject })
      send(build(count))
    })
  }
  /**
   * Calls a method of the session.
   *
   * @param method - Method to call.
   * @param value - Its argument.
   * @param onUnitFacts - Takes the result of each unit meanwhile, if given.
   * @returns What the method gives.
   */
  async function call<Method extends HostMethod>(
    method: Method,
    value?: unknown,
    onUnitFacts?: (facts: ReadLists<string[]>) => void,
  ): Promise<Awaited<ReturnType<NonNullable<BatchSession[Method]>>>> {
    let { files } = context
    let changed =
      method === 'dryRun' &&
      (files.length !== sent.length ||
        files.some((file, index) => file !== sent[index]))
    if (changed) {
      sent = [...files]
    }
    return (await ask(
      id => ({
        ...(onUnitFacts !== undefined && { unitFacts: true }),
        ...(changed && { files: sent }),
        kind: 'call',
        method,
        value,
        id,
      }),
      onUnitFacts,
    )) as Awaited<ReturnType<NonNullable<BatchSession[Method]>>>
  }
  /**
   * Waits until the host ended, but not for something the project left running
   * in it. Everything it printed is written then.
   */
  async function settle(): Promise<void> {
    await Promise.race([ended, sleep(END_GRACE, undefined, { ref: false })])
  }
  /**
   * Handles a message of the host. The project's code may send others.
   *
   * @param message - Message of the host.
   */
  function receive(message: HostMessage | null): void {
    switch (message?.kind) {
      case 'unit-facts': {
        let facts = mapReadLists(message.facts, readPaths(message.paths))
        waiting.get(message.id)?.onUnitFacts?.(facts)
        break
      }
      case 'unit-end':
        context.onUnitEnd?.(message.end)
        break
      case 'failure': {
        let { stack, id } = message
        waiting.get(id)?.reject(new Error(message.message, { cause: stack }))
        waiting.delete(id)
        break
      }
      case 'answer': {
        let { paths, value, id } = message
        waiting
          .get(id)
          ?.resolve(
            paths ?
              mapReadLists(value as ReadLists<WrittenList>, readPaths(paths))
            : value,
          )
        waiting.delete(id)
        break
      }
      case 'output':
        if (message.file === null) {
          output = (output + message.text).slice(-OUTPUT_LIMIT)
        }
        context.onOutput?.(message.text, message.file)
        break
      default:
    }
  }
  /**
   * Closes the session and waits for the host. A host that is gone has nothing
   * left to close.
   */
  async function closeHost(): Promise<void> {
    try {
      await call('close')
    } catch (error) {
      if (failure === null) {
        throw error
      }
    } finally {
      await settle()
    }
  }
  process.on('exit', stop)
  host.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk)
  })
  host.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk)
  })
  host.on('message', receive)
  let ended = watch()
  signal?.addEventListener(
    'abort',
    () => {
      send({ kind: 'interrupt' })
      setTimeout(() => {
        if (started === null) {
          stop()
        }
      }, START_LIMIT).unref()
    },
    { once: true },
  )
  try {
    started = (await ask(
      id =>
        ({
          context: {
            ...(parallelUnits !== undefined && { parallelUnits }),
            workDirectory,
            files: sent,
            concurrency,
            root,
          },
          callbacks: {
            onUnitEnd: context.onUnitEnd !== undefined,
            onOutput: context.onOutput !== undefined,
          },
          kind: 'start',
          options,
          id,
        }) satisfies HostStart,
    )) as HostSession
  } catch (error) {
    await settle()
    throw error
  }
  let closed: Promise<void> | null = null
  return {
    ...started,
    runIsolated: (plan, onUnitFacts) =>
      call(
        'runIsolated',
        plan,
        onUnitFacts === undefined ? undefined : (
          ({ units }) => {
            onUnitFacts(units![0] as IsolatedFacts)
          }
        ),
      ),
    runBatch: (plan, onUnitFacts) =>
      call(
        'runBatch',
        plan,
        onUnitFacts as ((facts: ReadLists<string[]>) => void) | undefined,
      ),
    close: () => {
      closed ??= closeHost()
      return closed
    },
    dryRun: request => call('dryRun', request),
    listTestFiles: () => call('listTestFiles'),
    cacheInputs: () => call('cacheInputs'),
  }
}
