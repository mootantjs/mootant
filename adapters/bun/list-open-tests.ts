import type { BunRecord } from './types/bun-record'

/**
 * Lists the tests of a dry run whose attempt has begun and not ended.
 *
 * @param records - Records of the process so far.
 * @returns The records with which they began, in that order.
 */
export function listOpenTests(
  records: readonly BunRecord[],
): Extract<BunRecord, { kind: 'open' }>[] {
  let open = new Map<number, Extract<BunRecord, { kind: 'open' }>>()
  for (let record of records) {
    if (record.kind === 'open') {
      open.set(record.seq, record)
    } else if (record.kind === 'try') {
      open.delete(record.seq)
    }
  }
  return [...open.values()]
}
