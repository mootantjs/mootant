import type { JestRecord } from './jest-record'
import type { JestUnit } from './jest-unit'
import type { VmSide } from './vm-side'

/**
 * The token-guarded writer of a worker's records. It lives on `process`, whose
 * copy in a test's vm holds the same object, so a leftover timer of an earlier
 * unit holds an old token and cannot write into this one.
 */
export interface WorkerChannel {
  /**
   * Appends a record with `time` to the out file when the token is the current
   * one and a file is open. Never throws: a line that fails to write stays
   * queued, in order, for the next write.
   */
  write(token: number, record: JestRecord): void

  /**
   * Raises the token, makes the unit current and writes `start`; no test code
   * runs when it throws.
   *
   * @throws {Error} When the out file does not open.
   */
  begin(unit: JestUnit): number

  /**
   * Tells whether the current unit wrote a file itself; false before the first
   * unit.
   */
  owns(file: string): boolean

  /**
   * Enters the store of the test environment's calls
   * (`WorkerCalls.environment`) for what the current unit runs from here on;
   * the last setup file calls it.
   */
  enterEnvironment(): void

  /**
   * Takes in the absolute path of a file or directory that the current unit
   * reads in another way than through `node:fs`; does nothing before the first
   * unit.
   */
  read(file: string): void

  /**
   * Current unit, or null before the first.
   */
  unit: JestUnit | null

  /**
   * Files Jest's runtime of the current unit read as the sources of the modules
   * of the vm (`listRuntimeFiles`): what its file cache held before each reset
   * of its modules (`keepResetLoads`) and once the test framework returned.
   */
  loads: Set<string>

  /**
   * What the vm's setup registered for the current unit, or null while it has
   * not run.
   */
  vm: VmSide | null

  /**
   * Token of the current unit.
   */
  token: number

  /**
   * Flushes what it can and closes the out file. Never throws; a later write
   * does nothing.
   */
  end(): void
}
