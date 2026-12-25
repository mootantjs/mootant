import type { BunTry } from '../../adapters/bun/types/bun-run'

/**
 * Creates the record of a passed attempt of the first test of a dry unit of Bun
 * that evaluated no site.
 *
 * @param fields - Fields that differ; `name` at least.
 * @returns The record.
 */
export function createBunTry(
  fields: Pick<BunTry, 'name'> & Partial<BunTry>,
): BunTry {
  return {
    overlapped: false,
    timedOut: false,
    reached: false,
    skipped: false,
    occurrence: 0,
    message: null,
    failed: false,
    kind: 'try',
    covers: [],
    hits: 0,
    seq: 0,
    ...fields,
  }
}
