import type { BunRecord } from '../../adapters/bun/types/bun-record'

/**
 * Creates the record with which an attempt of the first test of a dry unit of
 * Bun begins, with the limit that Bun gives a test by default.
 *
 * @param fields - Fields that differ; `name` at least.
 * @returns The record.
 */
export function createBunOpen(
  fields: Pick<Extract<BunRecord, { kind: 'open' }>, 'name'> &
    Partial<Extract<BunRecord, { kind: 'open' }>>,
): Extract<BunRecord, { kind: 'open' }> {
  return { timeout: 5000, occurrence: 0, kind: 'open', seq: 0, ...fields }
}
