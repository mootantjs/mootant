import type { ChildProcess } from 'node:child_process'

import { unsubscribe, subscribe } from 'node:diagnostics_channel'

import type {
  NativeTypescriptApi,
  NativeCompiler,
} from '../../types/source/native-typescript-api'

/**
 * Compiler of TypeScript 7.1 and later, which runs in a process of its own.
 */
interface OpenCompiler {
  /**
   * API of the compiler. Each request blocks this process until the answer.
   */
  api: NativeCompiler

  /**
   * Throws once Node.js closed a pipe of the process, as it does when the
   * process ends, so it has to be called before the first request after each
   * turn of the event loop. The next files and connections of this process get
   * the numbers of the closed descriptors, which the API goes on to use: a
   * request would go to such a file or connection and wait there for an
   * answer.
   *
   * @throws Error - When a pipe is closed.
   */
  ensureOpen(): void

  /**
   * Ends the process, unless it is gone. It never throws.
   */
  close(): void
}

/**
 * Starts a compiler and watches its process. The API starts and ends the
 * process and keeps it to itself, so this only looks for it among the processes
 * that Node.js tells of meanwhile. The command line that the API gives it tells
 * it from any other one, such as a helper of another tool that listens to the
 * same channel: nothing is done to those, and no process gets a signal from
 * here. An API that throws leaves its compiler running, so this closes the
 * input of that one, which then ends by itself. A compiler that does not start,
 * such as one whose file is not executable, emits an error that would end
 * mootant if nothing listened to it. Nor may the API close it: in many versions
 * of Node.js, a signal to a process without an id may go to the whole process
 * group, mootant and the script that runs it included. The channel is
 * experimental in Node.js; a compiler that is not found counts as open.
 *
 * @param typescript - API of the project's `typescript`.
 * @param cwd - Directory the compiler works in.
 * @returns Its API, and how to watch and end its process.
 * @throws Error - When the process does not start.
 */
export function openCompiler(
  typescript: NativeTypescriptApi,
  cwd: string,
): OpenCompiler {
  let children: Partial<ChildProcess>[] = []
  let started: NativeCompiler | null = null
  let failure: unknown

  /**
   * Notes a process, whose command line is not known yet.
   *
   * @param event - What Node.js tells of a process it creates.
   */
  function note(event: unknown): void {
    children.push((event as { process: ChildProcess }).process)
  }

  subscribe('child_process', note)
  try {
    started = new typescript.API({ cwd })
  } catch (error) {
    failure = error
  }
  unsubscribe('child_process', note)
  let compiler = children.find(
    ({ spawnargs }) => spawnargs?.includes('--api') && spawnargs.includes(cwd),
  ) as ChildProcess | undefined
  compiler?.on('error', () => {})
  if (compiler !== undefined && compiler.pid === undefined) {
    throw new Error(`${compiler.spawnfile} does not start. Is it executable?`)
  }
  if (started === null) {
    compiler?.stdin?.destroy()
    throw failure
  }
  let api = started

  /**
   * Tells whether Node.js closed a pipe of the compiler.
   *
   * @returns Whether nothing can be asked of it any more.
   */
  function isGone(): boolean {
    return (
      compiler?.stdin?.destroyed === true ||
      compiler?.stdout?.destroyed === true
    )
  }

  return {
    close() {
      if (!isGone()) {
        try {
          api.close()
        } catch {}
      }
    },
    ensureOpen() {
      if (isGone()) {
        throw new Error('The compiler has ended.')
      }
    },
    api,
  }
}
