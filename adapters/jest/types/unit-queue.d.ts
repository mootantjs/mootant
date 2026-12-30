/**
 * Units that wait for a slot when those of one test file may run at once.
 */
export interface UnitQueue<Unit> {
  /**
   * Gives the units one slot runs, each once it asks for the next one, until no
   * unit waits.
   */
  take(): Generator<Unit, void>

  /**
   * Leaves no unit waiting, so no slot gets another one.
   */
  stop(): void
}
