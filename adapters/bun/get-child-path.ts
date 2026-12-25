import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Finds a module of mootant that Bun loads by its path: the built one next to
 * this module in the package, else the TypeScript source.
 *
 * @param name - Name of the module in `preload/`, without extension.
 * @param directory - Directory of the adapter; this module's directory when
 *   omitted.
 * @returns Absolute path of the module.
 */
export function getChildPath(
  name: string,
  directory: string = import.meta.dirname,
): string {
  let built = path.join(directory, 'preload', `${name}.js`)
  return existsSync(built) ? built : (
      path.join(directory, 'preload', `${name}.ts`)
    )
}
