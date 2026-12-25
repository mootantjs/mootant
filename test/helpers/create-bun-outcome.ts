import type { BunOutcome } from '../../adapters/bun/types/bun-outcome'
import type { BunRecord } from '../../adapters/bun/types/bun-record'

import { createTestProcessOutcome } from './create-test-process-outcome'

/**
 * Creates the outcome of a test process of Bun that was started at time 0 and
 * exited with 0 at time 0, with a report without a case and nothing printed.
 *
 * @param records - Records it wrote, in order.
 * @param fields - Fields that differ from that clean exit.
 * @returns What the process left behind.
 */
export function createBunOutcome(
  records: BunRecord[],
  fields: Partial<BunOutcome> = {},
): BunOutcome {
  return {
    ...createTestProcessOutcome(records),
    errors: { outside: null, reason: null, count: 0, early: 0 },
    cases: [],
    ...fields,
  }
}
