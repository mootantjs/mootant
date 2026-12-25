import type { BunRecord } from './bun-record'

/**
 * Writer of the records of a unit, and its clock (`createBunWriter`).
 */
export interface BunWriter {
  /**
   * Appends a record that may wait for the next one that does not.
   */
  defer(record: BunRecord): void

  /**
   * Appends a record at once, after those that wait.
   */
  write(record: BunRecord): void

  /**
   * Epoch milliseconds by the clock of the file system, which fake timers do
   * not move.
   */
  now(): number
}
