import { writeSync } from 'node:fs'

import { REACHED_MARKER } from '../reached-marker'

/**
 * Milliseconds to wait before writing again to a full pipe.
 */
const RETRY_DELAY = 5

/**
 * `fs.writeSync` as this module loads.
 */
let write = writeSync

/**
 * `Atomics.wait` as this module loads, which no fake timer reaches.
 */
let { wait } = Atomics

/**
 * Memory that nobody writes to, on which the thread waits.
 */
let pause = new Int32Array(new SharedArrayBuffer(4))

/**
 * Prints the marker of the reach on a line of its own to standard error, where
 * Bun prints each failure as it happens. The line has to be there before the
 * code goes on, so the thread waits while the pipe is full; a standard error
 * that is closed takes no marker, nor any failure.
 */
export function printReachedMarker(): void {
  for (;;) {
    try {
      write(2, `\n${REACHED_MARKER}\n`)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
        return
      }
      wait(pause, 0, 0, RETRY_DELAY)
    }
  }
}
