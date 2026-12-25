import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

import { compareCodeUnits } from '../../core/compare-code-units'
import { listUpperFolders } from './list-upper-folders'

/**
 * Finds the Bun that the project's test command runs: the file that the command
 * names by a path; else the binary that a package manager links in
 * `node_modules/.bin` of the root or of a folder above it, up to the one with
 * the lockfile (`findLockfile`), as in a workspace; else the first one in the
 * `PATH` of the test processes, which Windows spells in any case. There npm
 * links scripts only, so the binary in the package `bun` beside them counts
 * too: from a folder `.bin` that of the folder around it, and from another one,
 * where npm installs global packages, that of its `node_modules`. Bun itself
 * reads no version that `package.json` or a file such as `.bun-version` asks
 * for.
 *
 * @param root - Project root.
 * @param environment - Environment variables of the test processes.
 * @param written - Bun as the test command names it: `bun`, or an absolute
 *   path.
 * @returns Absolute path of the binary, or of the shim of a version manager.
 * @throws {Error} When there is none.
 */
export function findBun(
  root: string,
  environment: NodeJS.ProcessEnv,
  written: string,
): string {
  let named = path.isAbsolute(written)
  let windows = process.platform === 'win32'
  let name = windows ? 'bun.exe' : path.basename(written)
  let key =
    windows ?
      Object.keys(environment)
        .toSorted(compareCodeUnits)
        .find(variable => variable.toUpperCase() === 'PATH')
    : 'PATH'
  let searched = (environment[key ?? ''] ?? '').split(path.delimiter)
  let places =
    named ?
      [path.dirname(written)]
    : [
        ...listUpperFolders(root).map(folder =>
          path.join(folder, 'node_modules', '.bin'),
        ),
        ...searched.filter(Boolean),
      ]
  let binary = places
    .flatMap(links => {
      let packages = path.basename(links) === '.bin' ? '..' : 'node_modules'
      return windows ?
          [links, path.join(links, packages, 'bun', 'bin')]
        : [links]
    })
    .map(folder => path.resolve(root, folder, name))
    .find(candidate => existsSync(candidate) && statSync(candidate).isFile())
  if (binary === undefined && named) {
    throw new Error(
      `The test command runs ${written}, but there is no such file; install Bun there, or set the bun adapter's command option to bun test.`,
    )
  }
  if (binary === undefined) {
    throw new Error(
      `mootant finds no bun in node_modules/.bin of ${root} or in the PATH; install Bun, add its folder to the PATH or add the bun package.`,
    )
  }
  return binary
}
