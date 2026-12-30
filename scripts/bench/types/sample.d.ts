import type { BenchReport } from './bench-report'

/**
 * One measured run of mootant.
 */
export interface Sample extends BenchReport {
  /**
   * Peak memory of the main process in KiB, without its child processes.
   */
  memory: number

  /**
   * Size of the report on stdout in bytes.
   */
  stdout: number

  /**
   * Milliseconds from the start of Node to the end of the process.
   */
  ms: number
}
