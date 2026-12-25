import path from 'node:path'

import { getPackageManifest } from '../../core/files/get-package-manifest'
import { listPackageFiles } from '../../core/files/list-package-files'
import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * Lists the files that decide what a test process did: the modules it loaded,
 * the files its code read, and what decides how the modules load: for the
 * directory of each one, the `package.json` files that decide its format
 * (`listPackageFiles`) and the `tsconfig.json` files that decide how it
 * compiles, and for a module of an installed package, the `package.json` that
 * decides what an import of the package resolves to (`getPackageManifest`).
 * Each path is the copy that the first test process of the run to list it gave
 * (`cache.paths`): the facts of a round's units keep their lists until the
 * round ends, so lists that share their strings keep a round from filling the
 * heap.
 *
 * @param process - What the test process did.
 * @param process.modules - Absolute paths of the modules it loaded.
 * @param process.files - Absolute paths of the files its code read.
 * @param cache - Lists found before by directory and the copy of each path
 *   listed so far, shared by the test files of a run.
 * @param cache.packages - Lists of `package.json` files.
 * @param cache.paths - Paths by themselves.
 * @param listTsconfigs - Lists the `tsconfig.json` files that decide how the
 *   modules of a directory compile.
 * @returns Absolute paths, sorted, missing files among them.
 */
export function listModuleInputs(
  process: { modules: Iterable<string>; files: Iterable<string> },
  cache: { packages: Map<string, string[]>; paths: Map<string, string> },
  listTsconfigs: (directory: string) => string[],
): string[] {
  let files = new Set([...process.modules, ...process.files])
  let directories = new Set<string>()
  for (let module of process.modules) {
    let manifest = getPackageManifest(module)
    if (manifest !== null) {
      files.add(manifest)
    }
    directories.add(path.dirname(module))
  }
  for (let directory of directories) {
    for (let found of [
      ...listPackageFiles(directory, cache.packages),
      ...listTsconfigs(directory),
    ]) {
      files.add(found)
    }
  }
  return [...files].toSorted(compareCodeUnits).map(found => {
    let known = cache.paths.get(found)
    if (known === undefined) {
      cache.paths.set(found, found)
    }
    return known ?? found
  })
}
