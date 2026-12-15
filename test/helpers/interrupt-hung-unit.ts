import { realpath, readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { setInterval, setTimeout } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'

import type { TestAdapter } from '../../types/adapter/test-adapter'

import { listProcessesIn } from './list-processes-in'
import { runMutants } from '../../core/run-mutants'
import { createBuiltIns } from './create-built-ins'
import { listProcesses } from './list-processes'
import { recordAdapter } from './record-adapter'

/**
 * Milliseconds between two looks at the processes.
 */
const POLL_INTERVAL = 100

/**
 * Milliseconds the hanging unit may take to start.
 */
const START_LIMIT = 60_000

/**
 * Milliseconds the processes of the run may take to end after it settled.
 */
const END_LIMIT = 2000

/**
 * Milliseconds in which the command line ends the process after an interrupt
 * whatever the adapter does (`AdapterContext.signal`): the run must settle
 * within them. They count, as there, from before the abort, so that what the
 * listeners of the signal do counts too.
 */
const SETTLE_LIMIT = 5000

/**
 * What the wait for the run gives when the run did not settle in time.
 */
const LATE = Symbol('late')

/**
 * What a run aborted during a hung unit is watched for.
 */
interface Watch {
  /**
   * Lines of the walk log when the first isolated run started, or null before.
   */
  walks: number | null

  /**
   * Processes this process started, directly or not, before the run.
   */
  before: Set<number>

  /**
   * Processes the run started, directly or not, seen so far.
   */
  seen: Set<number>
}

/**
 * Runs one mutant of a copy of the contract fixture whose unit hangs in an
 * endless loop, aborts the run while the unit loops, and tells how the run
 * ended and what it left behind. It waits for the run only as long as the
 * command line would, then kills the processes of the run that still live, so
 * that a run that goes on leaves nothing behind either. Every new process under
 * this process counts as the run's, so the caller needs a process of its own,
 * with `ps`. The run gets a private temporary directory, so that what other
 * test files leave there does not count. The copy's configuration must give
 * units a time budget far longer than the run takes, so that no watchdog of the
 * adapter ends the unit first.
 *
 * @param options - What to run.
 * @param options.adapter - Adapter of the run.
 * @param options.root - Root of the copy.
 * @param options.paths - Files to mutate.
 * @param options.mutant - Id of the mutant whose unit hangs.
 * @returns Whether the run settled within the five seconds the command line
 *   gives it and whether it rejected with the reason of the abort, whether the
 *   process that loops was one the run started, the processes it started that
 *   still live, the processes whose working directory is in the copy, the
 *   `mootant-*` entries left in the temporary directory and whether the work
 *   directory of the run is still there.
 */
export async function interruptHungUnit(options: {
  adapter: TestAdapter
  paths: string[]
  mutant: string
  root: string
}): Promise<{
  workDirectory: boolean
  leftovers: string[]
  rejected: boolean
  started: boolean
  inCopy: number[]
  alive: number[]
  soon: boolean
}> {
  let { root } = options
  let temporary = await realpath(
    await mkdtemp(path.join(tmpdir(), 'contract-tmpdir-')),
  )
  let watch: Watch = {
    before: new Set(listDescendants()),
    seen: new Set(),
    walks: null,
  }
  let { adapter, record } = recordAdapter(options.adapter, async () => {
    watch.walks ??= (await readWalks(root)).length
  })
  let controller = new AbortController()
  let run: Promise<unknown> = Promise.resolve(null)
  vi.stubEnv('TMPDIR', temporary)
  try {
    run = settle(
      runMutants({
        builtIns: createBuiltIns(adapter.name, adapter),
        mutantIds: [options.mutant],
        signal: controller.signal,
        paths: options.paths,
        concurrency: 2,
        cache: false,
        cwd: root,
      }),
    )
    let walker = await waitForWalk(watch, root, Date.now() + START_LIMIT)
    look(watch)
    let started = watch.seen.has(walker)
    let aborted = Date.now()
    controller.abort()
    let error = await Promise.race([run, setTimeout(SETTLE_LIMIT, LATE)])
    let soon = error !== LATE && Date.now() - aborted <= SETTLE_LIMIT
    return {
      leftovers: (await readdir(temporary)).filter(name =>
        name.startsWith('mootant-'),
      ),
      workDirectory: existsSync(record.context!.workDirectory),
      alive: await waitForEnd(watch, Date.now() + END_LIMIT),
      rejected: error === controller.signal.reason,
      inCopy: listProcessesIn(root),
      started,
      soon,
    }
  } finally {
    controller.abort()
    for (let pid of listAlive(watch)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        /* Ended already. */
      }
    }
    await Promise.race([run, setTimeout(END_LIMIT)])
    await rm(temporary, { recursive: true, force: true })
  }
}

/**
 * Waits until the walk of the fixture starts in an isolated run, which then
 * loops forever, and keeps noting the processes of the run meanwhile.
 *
 * @param watch - What the run is watched for, updated in place.
 * @param root - Root of the copy.
 * @param deadline - Time after which the wait fails.
 * @returns Id of the process that loops.
 */
async function waitForWalk(
  watch: Watch,
  root: string,
  deadline: number,
): Promise<number> {
  for await (let _tick of setInterval(POLL_INTERVAL)) {
    look(watch)
    let walks = await readWalks(root)
    if (watch.walks !== null && walks.length > watch.walks) {
      return walks[watch.walks]!
    }
    if (Date.now() > deadline) {
      break
    }
  }
  throw new Error('The unit of the hanging mutant never started.')
}

/**
 * Waits until no process the run started lives, or until a deadline.
 *
 * @param watch - What the run is watched for, updated in place.
 * @param deadline - Time after which the wait ends.
 * @returns Processes the run started that still live.
 */
async function waitForEnd(watch: Watch, deadline: number): Promise<number[]> {
  let alive = listAlive(watch)
  if (alive.length > 0) {
    for await (let _tick of setInterval(POLL_INTERVAL)) {
      alive = listAlive(watch)
      if (alive.length === 0 || Date.now() > deadline) {
        break
      }
    }
  }
  return alive
}

/**
 * Lists the live processes this process started, directly or not; a process
 * whose parent ended is no longer among them.
 *
 * @returns Ids of the processes.
 */
function listDescendants(): number[] {
  let rows = listLive()
  let below = new Set([process.pid])
  for (let size = 0; size !== below.size;) {
    ;({ size } = below)
    for (let row of rows) {
      if (below.has(row.ppid)) {
        below.add(row.pid)
      }
    }
  }
  below.delete(process.pid)
  return [...below]
}

/**
 * Reads the log the walk of the contract fixture writes, one line per walk that
 * started, with the id of its process.
 *
 * @param root - Root of the copy.
 * @returns Ids of the processes of the walks in the order they started, none
 *   before the first walk.
 */
async function readWalks(root: string): Promise<number[]> {
  try {
    let log = await readFile(path.join(root, 'walk.log'), 'utf8')
    return log.split('\n').filter(Boolean).map(Number)
  } catch {
    return []
  }
}

/**
 * Notes the processes the run started since the last look, then lists those
 * that live, wherever their parents are.
 *
 * @param watch - What the run is watched for, updated in place.
 * @returns Processes the run started that still live.
 */
function listAlive(watch: Watch): number[] {
  look(watch)
  let live = new Set(listLive().map(row => row.pid))
  return [...watch.seen].filter(pid => live.has(pid))
}

/**
 * Waits for a promise to settle.
 *
 * @param promise - Promise to wait for.
 * @returns Null when it fulfilled, or the reason it rejected with.
 */
async function settle(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return null
  } catch (error) {
    return error
  }
}

/**
 * Notes the processes this process started, directly or not, since the run
 * began.
 *
 * @param watch - What the run is watched for, updated in place.
 */
function look(watch: Watch): void {
  for (let pid of listDescendants()) {
    if (!watch.before.has(pid)) {
      watch.seen.add(pid)
    }
  }
}

/**
 * Lists the processes of the system that live; a zombie does not.
 *
 * @returns Id and parent id of each live process.
 */
function listLive(): { ppid: number; pid: number }[] {
  return listProcesses().filter(row => !row.stat.startsWith('Z'))
}
