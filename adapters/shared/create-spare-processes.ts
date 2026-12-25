import type { ChildProcess } from 'node:child_process'
import type { Writable } from 'node:stream'

import type { SpareProcesses } from './types/spare-processes'
import type { ProcessHandle } from './types/process-handle'

import { startTestProcess } from './start-test-process'
import { stopProcessGroup } from './stop-process-group'
import { findNextJobs } from './find-next-jobs'

/**
 * Creates the spare test processes of the jobs of a pool (`runInPool`). A spare
 * runs what the process of a job of its test file runs (`runTestFile`): `node`,
 * the session's flags and the test file, in the project root, with the
 * session's variables and file descriptor 3, but mootant's preload, which runs
 * before any module of the project, waits there for the unit (`readUnit`). So
 * the job that takes a spare skips the start of a process. Each time a job
 * starts, it takes a spare of its test file if one is alive, unless it must
 * start a new process. The spares then follow the jobs that wait first, one per
 * key, as the pool never runs two jobs with one key at once: a spare none of
 * them needs stops, and those they lack start, up to the most spares of the
 * session at once (`ProcessHandle.spares`); with none, no spare starts. A spare
 * that ended or could not start is dropped. Once the run is interrupted
 * (`AdapterContext.signal`), no spare starts.
 *
 * @param handle - Live session.
 * @param jobs - Real absolute path of the test file and key of each job, in the
 *   order of the pool.
 * @param startProcess - Starts a spare of a test file, for an adapter that
 *   gives each process more than the arguments of the session.
 * @returns The spares of the jobs.
 */
export function createSpareProcesses(
  handle: ProcessHandle,
  jobs: readonly { file: string; key: string }[],
  startProcess = (file: string): ChildProcess => startSpare(handle, file),
): SpareProcesses {
  let { context } = handle
  let spares = new Map<string, ChildProcess[]>()
  let following = findNextJobs(jobs)
  let waiting = new Map<string, number>()
  let started = new Set<number>()
  let alive = 0
  let next = 0
  /**
   * Starts a spare of a test file.
   *
   * @param file - Real absolute path of the test file.
   */
  function start(file: string): void {
    let spare = startProcess(file)
    spares.set(file, [...(spares.get(file) ?? []), spare])
    alive += 1
    /**
     * Drops the spare once it ended or could not start, unless a job took it.
     */
    function drop(): void {
      let list = spares.get(file)!
      if (list.includes(spare)) {
        spares.set(
          file,
          list.filter(entry => entry !== spare),
        )
        alive -= 1
      }
    }
    spare.on('error', drop)
    spare.on('exit', drop)
    if (spare.pid !== undefined) {
      let pipe = spare.stdio[3] as Writable | null
      pipe?.on('error', () => {})
    }
  }
  /**
   * Stops the spares that the first waiting jobs, one per key, do not need, and
   * starts those they lack; once the run is interrupted, does neither, as the
   * session stops every spare then. Those jobs are in `waiting`, which has the
   * key of each job before `next` that waits, so no job is looked at twice.
   */
  function fill(): void {
    if (context.signal?.aborted === true) {
      return
    }
    while (waiting.size < handle.spares && next < jobs.length) {
      let { key } = jobs[next]!
      if (!started.has(next) && !waiting.has(key)) {
        waiting.set(key, next)
      }
      next += 1
    }
    let needed = new Map<string, number>()
    for (let index of waiting.values()) {
      let { file } = jobs[index]!
      needed.set(file, (needed.get(file) ?? 0) + 1)
    }
    for (let [file, list] of spares) {
      let unused = list.splice(needed.get(file) ?? 0)
      alive -= unused.length
      stopAll(unused)
    }
    for (let [file, count] of needed) {
      for (
        let have = spares.get(file)?.length ?? 0;
        have < count && alive < handle.spares;
        have += 1
      ) {
        start(file)
      }
    }
  }
  return {
    take: (index, fresh) => {
      started.add(index)
      let { file, key } = jobs[index]!
      let later = following[index]!
      if (later < next) {
        waiting.set(key, later)
      } else if (waiting.get(key) === index) {
        waiting.delete(key)
      }
      let [spare = null, ...rest] = fresh ? [] : (spares.get(file) ?? [])
      if (spare !== null) {
        spares.set(file, rest)
        alive -= 1
        if (
          spare.pid === undefined ||
          spare.exitCode !== null ||
          spare.signalCode !== null
        ) {
          spare = null
        }
      }
      fill()
      return spare
    },
    stop: () => {
      for (let list of spares.values()) {
        stopAll(list)
      }
    },
  }
}

/**
 * Starts a spare process with the arguments of the session.
 *
 * @param handle - Live session.
 * @param file - Real absolute path of the test file.
 * @returns The process, which may still be starting.
 */
function startSpare(handle: ProcessHandle, file: string): ChildProcess {
  let { context } = handle
  return startTestProcess({
    output: context.onOutput === undefined ? 'ignore' : 'pipe',
    env: { ...handle.env, MOOTANT_UNIT_FD: '3' },
    args: [...handle.args, file],
    groups: handle.groups,
    node: handle.node,
    cwd: context.root,
    pipe: true,
  })
}

/**
 * Stops spare processes.
 *
 * @param list - The spares.
 */
function stopAll(list: readonly ChildProcess[]): void {
  for (let { pid } of list) {
    if (pid !== undefined) {
      stopProcessGroup(pid)
    }
  }
}
