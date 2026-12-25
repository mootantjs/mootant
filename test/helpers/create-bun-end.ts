import type { BunRecord } from '../../adapters/bun/types/bun-record'

/**
 * Creates the end record of a unit of Bun without a test, that read nothing and
 * evaluated no site.
 *
 * @param fields - Fields that differ.
 * @returns The record.
 */
export function createBunEnd(
  fields: Partial<Extract<BunRecord, { kind: 'end' }>> = {},
): Extract<BunRecord, { kind: 'end' }> {
  return {
    concurrent: false,
    environment: [],
    nodeTest: false,
    writes: false,
    modified: [],
    required: [],
    opened: null,
    kind: 'end',
    covers: [],
    files: [],
    past: [],
    ended: 0,
    total: 0,
    hits: 0,
    ...fields,
  }
}
