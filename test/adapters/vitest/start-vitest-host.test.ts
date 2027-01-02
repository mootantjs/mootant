import {
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { writeFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { getEventListeners } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { DryRunRequest } from '../../../types/adapter/dry-run-request'
import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { IsolatedPlan } from '../../../types/adapter/isolated-plan'
import type { SwitchedFile } from '../../../types/adapter/switched-file'
import type { BatchResult } from '../../../types/adapter/batch-result'
import type { BatchPlan } from '../../../types/adapter/batch-plan'
import type { UnitEnd } from '../../../types/adapter/unit-end'

import { startVitestHost } from '../../../adapters/vitest/start-vitest-host'

/**
 * Script of a host: it answers every request with the request itself, so a test
 * sees what crossed. The options of the adapter, which name a configuration
 * file, hold a script that the host runs first with `reply` and `request`.
 */
const HOST = `let run = new Function('request', 'reply', 'fail', process.argv[2] ?? '')
process.on('disconnect', () => { process.exit() })
process.on('message', request => {
  let reply = value => { process.send({ kind: 'answer', value, id: request.id }) }
  let fail = message => { process.send({ kind: 'failure', stack: 'Error: ' + message + '\\n    at host', message, id: request.id }) }
  if (request.kind !== 'interrupt' && run(request, reply, fail) !== undefined) {
    return
  }
  if (request.kind === 'start') {
    reply({ version: '5.0.4', workers: 2, diagnostics: [], request })
  } else if (request.kind === 'call') {
    reply(request)
    if (request.method === 'close') {
      process.disconnect()
    }
  }
})
`

/**
 * Switched files of a context, whose list the tests change.
 */
const [FILE, OTHER] = ['a', 'b'].map((name): SwitchedFile => ({
  file: `/project/src/${name}.ts`,
  switched: `switched ${name}`,
  original: name,
})) as [SwitchedFile, SwitchedFile]

/**
 * Path of the script of the host.
 */
let host = ''

vi.mock(import('../../../adapters/vitest/get-host-path'), () => ({
  getHostPath: () => host,
}))

/**
 * Creates the context of a session.
 *
 * @param parts - What differs from a context without callbacks.
 * @returns A context of a session in `/project`.
 */
function createContext(parts: Partial<AdapterContext> = {}): AdapterContext {
  return {
    workDirectory: '/project/work',
    root: '/project',
    concurrency: 2,
    files: [],
    ...parts,
  }
}

/**
 * Sets the script the next hosts run on each request.
 *
 * @param script - Body of a function with `request`, `reply` and `fail`; one
 *   that returns a value answers the request itself.
 */
function setScript(script: string): void {
  process.argv = [...process.argv.slice(0, 2), script]
}

describe('startVitestHost', () => {
  let { argv } = process
  let directory: string

  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-host-')),
    )
    host = path.join(directory, 'host.cjs')
    await writeFile(host, HOST)
  })

  beforeEach(() => {
    setScript('')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.argv = argv
  })

  afterAll(async () => {
    await rm(directory, { recursive: true })
  })

  it('hands the start and every call to the process of the session', async () => {
    let session = await startVitestHost(
      createContext({ parallelUnits: true, onOutput: () => {}, files: [FILE] }),
      { config: 'vitest.unit.ts' },
    )

    expect(session).toMatchObject({
      request: {
        context: {
          workDirectory: '/project/work',
          parallelUnits: true,
          root: '/project',
          concurrency: 2,
          files: [FILE],
        },
        callbacks: { onUnitEnd: false, onOutput: true },
        options: { config: 'vitest.unit.ts' },
        kind: 'start',
      },
      version: '5.0.4',
      diagnostics: [],
      workers: 2,
    })

    let isolated: IsolatedPlan = { units: [] }
    let batch: BatchPlan = { units: [] }

    await expect(session.runIsolated(isolated)).resolves.toMatchObject({
      method: 'runIsolated',
      value: isolated,
    })
    await expect(session.runBatch(batch)).resolves.toMatchObject({
      method: 'runBatch',
      value: batch,
    })
    await expect(session.listTestFiles()).resolves.toMatchObject({
      method: 'listTestFiles',
    })
    await expect(session.cacheInputs!()).resolves.toMatchObject({
      method: 'cacheInputs',
    })

    await session.close()
  })

  it('sends the switched files again only with a dry run before which their list changed', async () => {
    let files = [FILE]
    let request = {} as DryRunRequest
    let session = await startVitestHost(createContext({ files }), {})
    let sent: unknown[] = []
    /**
     * Notes the switched files that cross with a dry run.
     */
    async function run(): Promise<void> {
      let answer: unknown = await session.dryRun(request)
      sent.push((answer as { files?: unknown }).files)
    }
    await run()
    files.push(OTHER)
    await run()
    await run()
    files.shift()
    await run()
    files[0] = FILE
    await run()
    await session.close()

    expect(sent).toStrictEqual([
      undefined,
      [FILE, OTHER],
      undefined,
      [OTHER],
      [FILE],
    ])
  })

  it('reads the lists of files that cross with the results of runs', async () => {
    setScript(`
      let answer = (value, paths) => {
        process.send({ kind: 'answer', value, paths, id: request.id })
        return 1
      }
      if (request.method === 'dryRun') {
        return answer({ files: [{ dependencies: [0, 1] }] }, ['a.ts', 'b.ts'])
      }
      if (request.method === 'runIsolated') {
        return answer({ units: [{ inputs: { dependencies: 0 } }] }, [])
      }
    `)
    let session = await startVitestHost(createContext(), {})
    let dry = await session.dryRun({} as DryRunRequest)
    let isolated = await session.runIsolated({ units: [] })
    await session.close()

    expect(dry.files[0]!.dependencies).toStrictEqual(['a.ts', 'b.ts'])
    expect(isolated.units[0]!.inputs!.dependencies).toBe(
      dry.files[0]!.dependencies,
    )
  })

  it('hands on the facts of the units of the running isolated run only, and reads their lists also when nobody takes them', async () => {
    setScript(`
      if (request.method === 'runIsolated') {
        let list = request.id - 2
        let units = [{ unit: 0, inputs: { dependencies: [list] } }]
        let message = { kind: 'unit-facts', facts: { units: [] }, paths: [] }
        process.send({ ...message, id: 99 })
        message = { ...message, facts: { units }, paths: [list + '.ts'] }
        process.send({ ...message, id: request.id })
        units = [{ unit: 0, inputs: { dependencies: list } }]
        process.send({
          kind: 'answer',
          value: { units },
          paths: [],
          id: request.id,
        })
        return 1
      }
    `)
    let final: IsolatedFacts[] = []
    let session = await startVitestHost(createContext(), {})
    let result = await session.runIsolated({ units: [] }, facts => {
      final.push(facts)
    })
    let quiet = await session.runIsolated({ units: [] })
    await session.close()

    expect(final).toStrictEqual(result.units)
    expect(final[0]!.inputs!.dependencies).toStrictEqual(['0.ts'])
    expect(quiet.units[0]!.inputs!.dependencies).toStrictEqual(['1.ts'])
  })

  it('hands on the facts of the units of the running batch run', async () => {
    setScript(`
      if (request.method === 'runBatch') {
        let message = { kind: 'unit-facts', paths: ['a.ts'], id: request.id }
        let inputs = [{ unit: 0, dependencies: [0] }]
        process.send({ ...message, facts: { inputs, tries: [] } })
        inputs = [{ unit: 0, dependencies: 0 }]
        process.send({
          value: { inputs, tries: [] },
          kind: 'answer',
          id: request.id,
          paths: [],
        })
        return 1
      }
    `)
    let final: BatchResult[] = []
    let session = await startVitestHost(createContext(), {})
    let result = await session.runBatch({ units: [] }, facts => {
      final.push(facts)
    })
    await session.close()

    expect(final).toStrictEqual([result])
    expect(final[0]!.inputs![0]!.dependencies).toStrictEqual(['a.ts'])
  })

  it('calls the callbacks of the context and ignores messages of the project', async () => {
    setScript(`
      if (request.kind === 'start') {
        process.send(null)
        process.send('ready')
        process.send({ kind: 'answer', id: 99 })
        process.send({ kind: 'failure', message: 'x', id: 99 })
        process.send({ kind: 'output', text: 'log', file: 'a.test.ts' })
        process.send({ kind: 'unit-end', end: { id: 1 } })
      }
    `)
    let onOutput = vi.fn<(text: string, file: string | null) => void>()
    let onUnitEnd = vi.fn<(end?: UnitEnd) => void>()
    let session = await startVitestHost(
      createContext({ onUnitEnd, onOutput }),
      {},
    )
    await session.close()
    let quiet = await startVitestHost(createContext(), {})
    await quiet.close()

    expect(onOutput.mock.calls).toStrictEqual([['log', 'a.test.ts']])
    expect(onUnitEnd.mock.calls).toStrictEqual([[{ id: 1 }]])
  })

  it('writes what the project prints to the streams of this process before the session is closed', async () => {
    setScript(`
      if (request.method === 'close') {
        console.log('to stdout')
        console.error('to stderr')
      }
    `)
    let written: string[] = []
    for (let stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation(chunk => {
        written.push(String(chunk))
        return true
      })
    }
    let session = await startVitestHost(createContext(), {})
    await session.close()

    expect(written.toSorted()).toStrictEqual(['to stderr\n', 'to stdout\n'])
  })

  it('throws the error of a start that failed, with its stack as the cause', async () => {
    setScript("fail('No configuration.'); process.disconnect(); return 1")

    await expect(startVitestHost(createContext(), {})).rejects.toMatchObject({
      cause: 'Error: No configuration.\n    at host',
      message: 'No configuration.',
    })
  })

  it('closes once and throws the error of a close that failed', async () => {
    setScript(
      "if (request.method === 'close') { fail('Port is busy.'); process.disconnect(); return 1 }",
    )
    let session = await startVitestHost(createContext(), {})
    let closing = session.close()

    expect(session.close()).toBe(closing)
    await expect(closing).rejects.toThrow('Port is busy.')
  })

  it('rejects the running and later calls with the last output of Vitest when the host ends too early, and closes', async () => {
    setScript(`
      if (request.method === 'runBatch') {
        process.send({ kind: 'output', text: 'of a test', file: 'a.test.ts' })
        process.send({ kind: 'output', text: 'Unhandled Rejection', file: null })
        process.exit(3)
      }
    `)
    let message =
      'The Vitest process exited with code 3 before the run was over; a configuration, a plugin or a global setup may have ended it. Its last output:\nUnhandled Rejection'
    let session = await startVitestHost(createContext(), {})

    await expect(session.runBatch({ units: [] })).rejects.toThrow(
      new Error(message),
    )
    await expect(session.runIsolated({ units: [] })).rejects.toThrow(
      new Error(message),
    )
    await expect(session.close()).resolves.toBeUndefined()
  })

  it('rejects when the host ends as it starts', async () => {
    setScript("process.kill(process.pid, 'SIGKILL'); return 1")

    await expect(startVitestHost(createContext(), {})).rejects.toThrow(
      new Error(
        'The Vitest process was stopped by SIGKILL before the run was over; a configuration, a plugin or a global setup may have ended it.',
      ),
    )
  })

  it('does not wait for a host that something keeps running', async () => {
    setScript(`
      if (request.method === 'close') {
        process.removeAllListeners('disconnect')
        setTimeout(() => {}, 1500)
      }
    `)
    let session = await startVitestHost(createContext(), {})
    let start = performance.now()
    await session.close()

    expect(performance.now() - start).toBeLessThan(1400)
  })

  it('interrupts the host with the run, without a limit once the session started', async () => {
    setScript(`
      if (request.method === 'runBatch') {
        process.on('message', other => { if (other.kind === 'interrupt') reply('interrupted') })
        return 1
      }
    `)
    let controller = new AbortController()
    let { signal } = controller
    let session = await startVitestHost(createContext({ signal }), {})
    let running = session.runBatch({ units: [] })
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    controller.abort()
    vi.advanceTimersByTime(60_000)
    vi.useRealTimers()

    await expect(running).resolves.toBe('interrupted')

    await session.close()

    expect(getEventListeners(signal, 'abort')).toHaveLength(0)
  })

  it('sends nothing to a host that ended', async () => {
    let controller = new AbortController()
    let session = await startVitestHost(
      createContext({ signal: controller.signal }),
      {},
    )
    await session.close()
    controller.abort()

    await expect(session.runBatch({ units: [] })).rejects.toThrow(
      'The Vitest process exited with code 0 before the run was over',
    )
  })

  it('stops a host whose session does not start in time once the run is interrupted', async () => {
    setScript('for (;;) {}')
    let controller = new AbortController()
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    let starting = startVitestHost(
      createContext({ signal: controller.signal }),
      {},
    )
    controller.abort()
    vi.advanceTimersByTime(3999)
    vi.advanceTimersByTime(1)
    vi.useRealTimers()

    await expect(starting).rejects.toThrow('was stopped by SIGKILL')
  })

  it('stops the host when this process exits, and not after the host ended', async () => {
    let before = process.listeners('exit')
    let session = await startVitestHost(createContext(), {})
    let [stop, ...others] = process
      .listeners('exit')
      .filter(listener => !before.includes(listener))

    expect(others).toStrictEqual([])

    stop!(0)

    await expect(session.runBatch({ units: [] })).rejects.toThrow(
      'was stopped by SIGKILL',
    )
    expect(process.listeners('exit')).toStrictEqual(before)
  })
})
