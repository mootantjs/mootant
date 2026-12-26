import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { ProcessWatch } from '../../../adapters/shared/types/process-watch'

import { startTestProcess } from '../../../adapters/shared/start-test-process'
import { runTestProcess } from '../../../adapters/shared/run-test-process'

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Runs a process that emits only what the test tells it to, on fake timers.
 *
 * @returns The process, its standard output and what `runTestProcess` returned.
 */
async function runSilent(): Promise<{
  running: ReturnType<typeof runTestProcess>
  stdout: PassThrough
  child: ChildProcess
}> {
  directory = await mkdtemp(path.join(tmpdir(), 'mootant-process-'))
  let out = path.join(directory, 'out.jsonl')
  await writeFile(out, '')
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  let stdout = new PassThrough()
  let child = Object.assign(new ChildProcess(), {
    stdio: [null, stdout, null, null, null] as ChildProcess['stdio'],
    stderr: null,
    stdout,
  })
  let running = runTestProcess({
    deadline: () => Infinity,
    node: '/never/started',
    onOutput: () => {},
    groups: new Set(),
    env: process.env,
    cwd: directory,
    spare: child,
    args: [],
    out,
  })
  return { running, stdout, child }
}

/**
 * Runs a script of Node in a test process with an empty out file passed in
 * `OUT`.
 *
 * @param script - ES module code.
 * @param options - Deadline of the watchdog, receiver of the output and unit
 *   for file descriptor 3, if any.
 * @param options.deadline - Deadline of the watchdog; none by default.
 * @param options.onOutput - Receiver of the output.
 * @param options.unit - Unit to send on file descriptor 3.
 * @returns What the process left behind.
 */
async function run(
  script: string,
  options: {
    deadline?(watch: ProcessWatch<unknown>): number
    onOutput?(text: string): void
    unit?: string
  } = {},
): ReturnType<typeof runTestProcess> {
  directory = await mkdtemp(path.join(tmpdir(), 'mootant-process-'))
  let out = path.join(directory, 'out.jsonl')
  await writeFile(out, '')
  let { deadline = () => Infinity, ...extra } = options
  return runTestProcess({
    ...extra,
    args: ['--input-type=module', '-e', script],
    env: { ...process.env, OUT: out },
    node: process.execPath,
    groups: new Set(),
    cwd: directory,
    deadline,
    out,
  })
}

describe('runTestProcess', () => {
  afterEach(async () => {
    vi.useRealTimers()
    await rm(directory, { recursive: true, force: true })
  })

  it('collects records and output and the exit', async () => {
    let output: string[] = []
    let watches: ProcessWatch<unknown>[] = []
    let outcome = await run(
      String.raw`import { appendFileSync } from 'node:fs'
      appendFileSync(process.env.OUT, '{"kind":"loaded"}\nnot json\n')
      await new Promise(resolve => setTimeout(resolve, 150))
      appendFileSync(process.env.OUT, '{"kind":"close","seq":0}\n{"kind":')
      console.log('out')
      console.error('err')
      process.exitCode = 3`,
      {
        deadline: watch => {
          watches.push(structuredClone(watch))
          return Infinity
        },
        onOutput: text => {
          output.push(text)
        },
      },
    )

    expect(outcome).toMatchObject({
      records: [{ kind: 'loaded' }, { kind: 'close', seq: 0 }],
      signal: null,
      hung: false,
      code: 3,
    })
    expect(output.join('').split('\n').toSorted()).toStrictEqual([
      '',
      'err',
      'out',
    ])
    expect(watches.some(watch => watch.records.length === 1)).toBe(true)
    expect(watches.at(-1)!.last).toBeGreaterThanOrEqual(outcome.spawned)
  })

  it('stops the process group past the deadline', async () => {
    let started = Date.now()
    let outcome = await run(
      `import { spawn } from 'node:child_process'
      spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' })
      setInterval(() => {}, 1000)`,
      { deadline: watch => watch.spawned + 200 },
    )

    expect(outcome).toMatchObject({
      signal: 'SIGKILL',
      lingering: true,
      records: [],
      code: null,
      hung: true,
    })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('does not call a process hung that ended while main was busy', async () => {
    let outcome = await run(
      String.raw`import { appendFileSync } from 'node:fs'
      appendFileSync(process.env.OUT, '{"kind":"close"}\n')
      setTimeout(() => {}, 100)`,
      {
        deadline: watch => {
          if (watch.records.length === 0) {
            return Infinity
          }
          /**
           * Main sits in this tick until the process is gone, so its exit waits
           * to be handled when the deadline has passed.
           */
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)
          return 0
        },
      },
    )

    expect(outcome).toMatchObject({
      records: [{ kind: 'close' }],
      signal: null,
      hung: false,
      code: 0,
    })
  })

  it('leaves a detached process that holds the output behind, and tells when the process exited', async () => {
    let started = Date.now()
    let outcome = await run(
      `import { spawn } from 'node:child_process'
      spawn('sleep', ['5'], { detached: true, stdio: 'inherit' }).unref()`,
      { deadline: watch => watch.spawned + 3000, onOutput: () => {} },
    )

    expect(outcome).toMatchObject({ signal: null, hung: false, code: 0 })
    expect(Date.now() - started).toBeLessThan(4500)
    expect(outcome.exited).toBeGreaterThanOrEqual(started)
    expect(Date.now() - outcome.exited).toBeGreaterThanOrEqual(250)
  })

  it('leaves no timer behind once a process ended and its output closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await expect(
      run('console.log("out")', { onOutput: () => {} }),
    ).resolves.toMatchObject({ code: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops waiting for the output as soon as it closes', async () => {
    let { running, stdout, child } = await runSilent()
    child.emit('exit', 0, null)

    expect(vi.getTimerCount()).toBe(2)

    child.emit('close', 0, null)

    expect(vi.getTimerCount()).toBe(0)
    expect(stdout.destroyed).toBe(false)
    await expect(running).resolves.toMatchObject({ signal: null, code: 0 })
  })

  it('gives held output 300 ms to close, then drops it and settles once', async () => {
    let { running, stdout, child } = await runSilent()
    let settled = vi.fn()
    void running.then(settled)
    child.emit('exit', 3, null)
    await vi.advanceTimersByTimeAsync(299)

    expect(stdout.destroyed).toBe(false)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)

    expect(stdout.destroyed).toBe(true)
    expect(settled).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ signal: null, code: 3 }),
    )
    expect(vi.getTimerCount()).toBe(0)
    expect(() => child.emit('close', 3, null)).not.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts no wait for the output after an error ended the run', async () => {
    let { running, child } = await runSilent()
    child.emit('error', new Error('spawn EAGAIN'))

    await expect(running).rejects.toThrow('spawn EAGAIN')
    expect(vi.getTimerCount()).toBe(0)

    child.emit('exit', 1, null)

    expect(vi.getTimerCount()).toBe(0)
  })

  it('holds its group in the set of its session while it runs, and not after', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-process-'))
    let out = path.join(directory, 'out.jsonl')
    await writeFile(out, '')
    let groups = new Set<number>()
    let running = runTestProcess({
      args: [
        '--input-type=module',
        '-e',
        'await new Promise(resolve => setTimeout(resolve, 300))',
      ],
      deadline: () => Infinity,
      node: process.execPath,
      env: process.env,
      cwd: directory,
      groups,
      out,
    })

    expect(groups.size).toBe(1)

    await running

    expect(groups.size).toBe(0)
  })

  it('sends a new process its unit on file descriptor 3, and runs a spare process instead of a new one', async () => {
    let script = String.raw`import { appendFileSync, readFileSync } from 'node:fs'
      appendFileSync(process.env.OUT, JSON.stringify({ kind: readFileSync(3, 'utf8').trim() }) + '\n')`

    await expect(run(script, { unit: 'fresh' })).resolves.toMatchObject({
      lingering: process.platform === 'win32',
      records: [{ kind: 'fresh' }],
    })

    let out = path.join(directory, 'spare.jsonl')
    await writeFile(out, '')
    let groups = new Set<number>()
    let spare = startTestProcess({
      args: ['--input-type=module', '-e', script],
      env: { ...process.env, OUT: out },
      node: process.execPath,
      output: 'ignore',
      cwd: directory,
      pipe: true,
      groups,
    })
    await new Promise(resolve => {
      setTimeout(resolve, 100)
    })
    let handout = Date.now()
    let outcome = await runTestProcess({
      deadline: () => Infinity,
      node: '/never/started',
      env: process.env,
      cwd: directory,
      unit: 'spare',
      args: [],
      groups,
      spare,
      out,
    })

    expect(outcome).toMatchObject({ records: [{ kind: 'spare' }], code: 0 })
    expect(outcome.spawned).toBeGreaterThanOrEqual(handout)
    expect(groups.size).toBe(0)
  })

  it.skipIf(process.platform === 'win32')(
    'tells when a process of its group outlived it, and stops it',
    async () => {
      let started = Date.now()
      let outcome = await run(
        `import { spawn } from 'node:child_process'
        spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }).unref()`,
      )

      expect(outcome).toMatchObject({ lingering: true, hung: false, code: 0 })
      expect(Date.now() - started).toBeLessThan(5000)
    },
  )

  it('takes no harm when a process ends before it read its unit', async () => {
    await expect(
      run('process.exit(0)', { unit: 'x'.repeat(4_000_000) }),
    ).resolves.toMatchObject({ records: [], code: 0 })
  })

  it('drops the output without a receiver', async () => {
    await expect(run('console.log("dropped")')).resolves.toMatchObject({
      code: 0,
    })
  })

  it('rejects when the process cannot start', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-process-'))
    let out = path.join(directory, 'out.jsonl')
    await writeFile(out, '')

    await expect(
      runTestProcess({
        node: path.join(directory, 'missing-node'),
        deadline: () => Infinity,
        groups: new Set(),
        env: process.env,
        cwd: directory,
        unit: 'never',
        args: [],
        out,
      }),
    ).rejects.toThrow(/ENOENT/u)
  })
})
