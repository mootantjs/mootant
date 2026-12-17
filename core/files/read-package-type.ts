import { readFileSync } from 'node:fs'

import { stripByteOrderMark } from '../text/strip-byte-order-mark'

/**
 * Reads the `type` field of a `package.json`, after the byte order mark that
 * may start it, as Node does.
 *
 * @param file - Absolute path of the `package.json`, which may be missing.
 * @param cache - Fields read before, by path; filled here.
 * @returns The field, or null when the file or the field is missing.
 */
export function readPackageType(
  file: string,
  cache: Map<string, unknown>,
): unknown {
  if (!cache.has(file)) {
    let type: unknown = null
    try {
      let manifest = JSON.parse(
        stripByteOrderMark(readFileSync(file, 'utf8')),
      ) as { type?: unknown }
      type = manifest.type ?? null
    } catch {}
    cache.set(file, type)
  }
  return cache.get(file)
}
