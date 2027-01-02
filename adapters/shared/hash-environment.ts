import { indexEnvironmentHashes } from './index-environment-hashes'
import { hashVariables } from './hash-variables'

/**
 * Hashes the environment variables of the test processes for the cache: each
 * value by name, and all of them and their names for code that lists them
 * (`indexEnvironmentHashes`).
 *
 * @param environment - Environment variables of the test processes.
 * @returns Hashes by name, sorted by name, with those two.
 */
export function hashEnvironment(
  environment: NodeJS.ProcessEnv,
): Record<string, string> {
  return indexEnvironmentHashes(Object.entries(hashVariables(environment)), [])
}
