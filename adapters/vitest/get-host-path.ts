import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Finds the module that the process of a Vitest session runs: the built
 * `host.js` next to this module in the package, else the `host.ts` source.
 *
 * @param directory - Directory of the adapter; this module's directory when
 *   omitted.
 * @returns Absolute path of the module.
 */
export function getHostPath(directory: string = import.meta.dirname): string {
  let built = path.join(directory, 'host.js')
  return existsSync(built) ? built : path.join(directory, 'host.ts')
}
