/**
 * Finds the hash of a value test code read by its name. Windows gives code a
 * variable by its name in any letter case, such as `Path` for `PATH`, so there
 * a name in another case finds the variable it read too; not one with `=`,
 * which no variable has, such as that of a key Vitest provides.
 *
 * @param variables - Hashes of the values of the environment variables of each
 *   project, by name (`CacheInputs.environment`).
 * @param project - Name of the project of the test file.
 * @param name - Name read, or `*`.
 * @returns Hash of its value, or null when it is not set.
 */
export function getVariableHash(
  variables: Readonly<Record<string, Readonly<Record<string, string>>>>,
  project: string,
  name: string,
): string | null {
  let hashes = Object.hasOwn(variables, project) ? variables[project]! : {}
  if (Object.hasOwn(hashes, name)) {
    return hashes[name]!
  }
  if (process.platform !== 'win32' || name.includes('=')) {
    return null
  }
  let upper = name.toUpperCase()
  let key = Object.keys(hashes).find(
    other => other.length === name.length && other.toUpperCase() === upper,
  )
  return key === undefined ? null : hashes[key]!
}
