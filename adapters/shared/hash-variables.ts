import { createHash } from 'node:crypto'

import { PACKAGE_MANAGER_PATH } from './package-manager-path'

/**
 * Folder with a random name in which `pnpm/action-setup` installs pnpm anew for
 * each job of GitHub Actions, in the path of pnpm.
 */
const SETUP_FOLDER =
  /(?<=[/\\]setup-pnpm[/\\]node_modules[/\\]\.bin[/\\]global[/\\]v\d+[/\\])[\da-f]+-[\da-f]+-\d+(?=[/\\])/u

/**
 * Hashes the values of environment variables for the cache: each by name, and
 * the path of a package manager in a random folder of a CI job without the name
 * of the folder too (`PACKAGE_MANAGER_PATH.listed`).
 *
 * @param environment - Values to hash, those that are set.
 * @returns SHA-256 in hex by name.
 */
export function hashVariables(
  environment: NodeJS.ProcessEnv,
): Record<string, string> {
  let values = { ...environment }
  let path = environment[PACKAGE_MANAGER_PATH.exact]
  if (path !== undefined && SETUP_FOLDER.test(path)) {
    values[PACKAGE_MANAGER_PATH.listed] = path.replace(SETUP_FOLDER, '*')
  }
  return Object.fromEntries(
    Object.entries(values).flatMap(([name, value]) =>
      value === undefined ?
        []
      : [[name, createHash('sha256').update(value).digest('hex')] as const],
    ),
  )
}
