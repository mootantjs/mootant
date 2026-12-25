/**
 * Variables that no process of Bun inherits, from whichever source: mootant's
 * own, and those of Bun's inspector, which would take the same port in every
 * process or connect each one to an editor.
 */
const LEFT_OUT = /^(?:MOOTANT_.*|BUN_INSPECT(?:_CONNECT_TO|_NOTIFY)?)$/u

/**
 * Variables that Bun itself needs to have another value than the project's:
 * where one tells of a CI, it writes no snapshot that a mutant asks for; the
 * words of `BUN_OPTIONS` and the module of `BUN_INSPECT_PRELOAD` go through
 * mootant's reading of the command; and a crash that a mutant causes sends no
 * report to Bun's authors. The mark of a CI is the one of Screwdriver, a
 * service, since `.env` files set `CI` and `CONTINUOUS_INTEGRATION` or make
 * other values of them, and a variable that Bun was started with wins there.
 */
const OWN_VALUES: NodeJS.ProcessEnv = {
  BUN_ENABLE_CRASH_REPORTING: '0',
  BUN_INSPECT_PRELOAD: undefined,
  BUN_OPTIONS: undefined,
  SCREWDRIVER: 'true',
}

/**
 * Values of `CI` with which no other variable tells Bun of a CI.
 */
const NO_CI = /^(?:0|false|no|off)?$/iu

/**
 * Makes the variables of every process of Bun: those of mootant's process, then
 * those of the test command and of the option `env`, with the few that Bun gets
 * a value of mootant's for. Bun reads these as it starts, and mootant's preload
 * gives the tests the project's values back.
 *
 * @param sources - Variables in the order they win over those before.
 * @returns The variables of the project (`project`), those of the processes
 *   (`env`), and the project's value of each that differs, null for one that
 *   the project does not have, for the preload to give back (`restore`).
 */
export function createBunEnvironment(...sources: NodeJS.ProcessEnv[]): {
  restore: Record<string, string | null>
  project: NodeJS.ProcessEnv
  env: NodeJS.ProcessEnv
} {
  let project = Object.fromEntries(
    sources
      .flatMap(source => Object.entries(source))
      .filter(([name, value]) => value !== undefined && !LEFT_OUT.test(name)),
  )
  let own = {
    ...OWN_VALUES,
    ...(NO_CI.test(project['CI'] ?? 'true') && { CI: undefined }),
  }
  return {
    restore: Object.fromEntries(
      Object.entries(own)
        .filter(([name, value]) => value !== project[name])
        .map(([name]) => [name, project[name] ?? null]),
    ),
    env: Object.fromEntries(
      Object.entries({ ...project, ...own }).filter(
        ([, value]) => value !== undefined,
      ),
    ),
    project,
  }
}
