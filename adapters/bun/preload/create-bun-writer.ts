import { fstatSync, writeSync, openSync } from 'node:fs'

import type { BunRecord } from '../types/bun-record'
import type { BunWriter } from '../types/bun-writer'

/**
 * Characters of waiting records from which on they are written at once.
 */
const DEFERRED_LIMIT = 16_384

/**
 * Opens the out file of a unit for appending and returns its writer. Each
 * record is one JSON line, written synchronously. The records that may wait are
 * written together with the next one that does not, since a process loads
 * hundreds of modules and a call of the system costs more than the line. The
 * clock is the time of the last change of the file: fake timers of `bun:test`
 * move every clock of the process, but not the one of the file system; the
 * empty line it writes for that is no record. The descriptor and the functions
 * are taken when the writer is made, before test code can replace any of them.
 *
 * @param out - Absolute path of the out file.
 * @returns Writer of the records of the unit, which also tells the time.
 */
export function createBunWriter(out: string): BunWriter {
  let descriptor = openSync(out, 'a')
  let { stringify } = JSON
  let append = writeSync
  let getStats = fstatSync
  let waiting = ''

  /**
   * Appends what waits, then a text.
   *
   * @param text - Text that ends with a line feed, or an empty one.
   */
  function flush(text: string): void {
    append(descriptor, waiting + text)
    waiting = ''
  }

  /**
   * Makes the line of a record.
   *
   * @param record - Record of the unit.
   * @returns Its JSON with a line feed.
   */
  function getLine(record: BunRecord): string {
    return `${stringify(record)}\n`
  }

  return {
    defer: record => {
      waiting += getLine(record)
      if (waiting.length > DEFERRED_LIMIT) {
        flush('')
      }
    },
    now: () => {
      flush('\n')
      return getStats(descriptor).mtimeMs
    },
    write: record => {
      flush(getLine(record))
    },
  }
}
