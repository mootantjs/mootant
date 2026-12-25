import type { TestProcessOutcome } from '../../shared/types/test-process-outcome'

/**
 * What a process of Bun without a unit left behind (`askBun`).
 */
export interface BunAnswer<Entry> extends TestProcessOutcome<Entry> {
  /**
   * End of what it printed to its two streams.
   */
  printed: string
}
