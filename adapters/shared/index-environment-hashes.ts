import { HOSTED_RUNNER_VARIABLES } from '../../core/cache/hosted-runner-variables'
import { VOLATILE_VARIABLES } from '../../core/cache/volatile-variables'
import { CI_RUN_VARIABLES } from '../../core/cache/ci-run-variables'
import { compareCodeUnits } from '../../core/compare-code-units'
import { createDigest } from '../../core/cache/create-digest'
import { PACKAGE_MANAGER_PATH } from './package-manager-path'
import { hashVariables } from './hash-variables'
import { LISTED_NAMES } from './listed-names'

/**
 * Indexes the hashes of the environment variables of a test runner for the
 * cache: the hash of each variable by name, under `*` a hash of all of them but
 * those that change from one shell to another (`VOLATILE_VARIABLES`) or only
 * tell which CI run it is (`CI_RUN_VARIABLES`; `HOSTED_RUNNER_VARIABLES` only
 * on a machine that GitHub hosts), and those the test runner sets itself, with
 * the path of a package manager without the random folder of a CI job
 * (`PACKAGE_MANAGER_PATH`), and under `LISTED_NAMES` a hash of the names alone
 * of the same variables.
 *
 * @param hashes - Hashes of the variables (`hashVariables`), with their names,
 *   in any order.
 * @param ignored - Further variables left out of both, such as those a test
 *   runner numbers its workers with.
 * @returns Hashes by name, sorted by name (`compareCodeUnits`), then that of
 *   the names and `*`.
 */
export function indexEnvironmentHashes(
  hashes: readonly (readonly [string, string])[],
  ignored: readonly string[],
): Record<string, string> {
  let sorted = hashes.toSorted(([left], [right]) =>
    compareCodeUnits(left, right),
  )
  let { [PACKAGE_MANAGER_PATH.listed]: path, ...byName } =
    Object.fromEntries(sorted)
  let hosted = hashVariables({ RUNNER_ENVIRONMENT: 'github-hosted' })
  let isHosted = byName['RUNNER_ENVIRONMENT'] === hosted['RUNNER_ENVIRONMENT']
  let listed = Object.entries({
    ...byName,
    ...(path !== undefined && { [PACKAGE_MANAGER_PATH.exact]: path }),
  }).filter(
    ([name]) =>
      !VOLATILE_VARIABLES.has(name) &&
      (!CI_RUN_VARIABLES.has(name) ||
        (!isHosted && HOSTED_RUNNER_VARIABLES.has(name))) &&
      !ignored.includes(name),
  )
  return {
    ...byName,
    [LISTED_NAMES]: createDigest(listed.map(([name]) => name)),
    '*': createDigest(listed),
  }
}
