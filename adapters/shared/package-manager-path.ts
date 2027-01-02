/**
 * Variable with the path of the package manager that runs the command, and the
 * name its hash without the random folder of a CI job goes by
 * (`hashVariables`), which no variable has. Code that reads the variable by
 * name depends on the first, the hash of all variables on the second.
 */
export const PACKAGE_MANAGER_PATH = {
  listed: 'npm_execpath=',
  exact: 'npm_execpath',
}
