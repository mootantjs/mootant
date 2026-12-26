import { symlink, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { locatePackage } from '../../core/files/locate-package'

/**
 * Links a package into a `node_modules` folder, as a package manager installs
 * it there.
 *
 * @param modules - The `node_modules` folder.
 * @param name - Name of the package, scoped or not.
 * @param directory - Directory of the package; the one installed for the
 *   repository when omitted.
 */
export async function linkPackage(
  modules: string,
  name: string,
  directory: string = locatePackage(
    name,
    path.resolve(import.meta.dirname, '../..'),
  )!,
): Promise<void> {
  let target = path.join(modules, name)
  await mkdir(path.dirname(target), { recursive: true })
  await symlink(directory, target)
}
