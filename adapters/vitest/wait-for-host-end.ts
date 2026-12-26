import type { ChildProcess } from 'node:child_process'

/**
 * Milliseconds to wait for the output of the host to close after it exited, as
 * a process that the project started may still hold it.
 */
const CLOSE_GRACE = 300

/**
 * Waits until the process of a Vitest session ended and its output was read.
 *
 * @param host - The process, just started.
 * @returns How it ended, or that it could not start, as the end of a sentence.
 */
export function waitForHostEnd(host: ChildProcess): Promise<string> {
  return new Promise(resolve => {
    host.once('error', error => {
      resolve(`could not start (${error.message})`)
    })
    host.once('exit', (code, signal) => {
      let how =
        code === null ? `was stopped by ${signal}` : `exited with code ${code}`
      let grace = setTimeout(() => {
        host.stdout?.destroy()
        host.stderr?.destroy()
        resolve(how)
      }, CLOSE_GRACE)
      host.once('close', () => {
        clearTimeout(grace)
        resolve(how)
      })
    })
  })
}
