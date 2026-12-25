import type { TestProcessOutcome } from '../../shared/types/test-process-outcome'
import type { BunRecord } from './bun-record'
import type { BunErrors } from './bun-errors'
import type { BunCase } from './bun-case'

/**
 * What a test process of Bun left behind (`runBunFile`), its late records
 * folded into the record of its end.
 */
export interface BunOutcome extends TestProcessOutcome<BunRecord> {
  /**
   * Cases of its report in the order the tests ended, or null when the report
   * is missing or cut short, as after a crash or `process.exit()`.
   */
  cases: BunCase[] | null

  /**
   * What it printed about its failures.
   */
  errors: BunErrors
}
