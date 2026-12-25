import type { VitestOutRecord, VitestHeartbeat } from './vitest-worker'

/**
 * What one unit of a Vitest run left behind.
 */
export interface UnitOutcome {
  /**
   * Reads the records the worker wrote, in order (`readOutRecords`). Each call
   * reads them again, as those of all units at once could fill the memory.
   */
  readRecords(): VitestOutRecord[]

  /**
   * Last heartbeat of the worker the watchdog stopped, or null.
   */
  hung: VitestHeartbeat | null

  /**
   * Process id of the worker that claimed the unit, or null when no worker
   * claimed it.
   */
  pid: number | null

  /**
   * Whether a worker claimed the unit.
   */
  claimed: boolean
}

/**
 * Records of one unit of a Vitest run and how its worker ended.
 */
export interface UnitRecords extends Pick<UnitOutcome, 'hung' | 'pid'> {
  /**
   * Records the worker wrote, in order, as the main process reads them
   * (`readOutRecords`).
   */
  records: VitestOutRecord[]
}
