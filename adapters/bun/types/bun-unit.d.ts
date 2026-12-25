import type { ProcessUnit } from '../../shared/types/process-unit'

/**
 * What one test process of Bun runs, as the main process passes it to the
 * preload, JSON encoded (`readUnit`): a test file with the original code or
 * with one mutant.
 */
export interface BunUnit extends ProcessUnit {
  /**
   * The project's value of each variable that mootant started Bun with another
   * value for, null for one that the project does not set
   * (`createBunEnvironment`).
   */
  restore: Record<string, string | null>

  /**
   * Absolute path of the preload that tells which switched files load in the
   * processes and workers that the tests start (`installChildRecorder`), or
   * null not to ask.
   */
  recorder: string | null

  /**
   * Number that stands for the one Bun gives each of its processes under
   * `--parallel`, or null when the test command does not have the flag.
   */
  slot: number | null

  /**
   * Real absolute path of the only file to switch, that of the mutant, or null
   * to switch every file of the plan, as in a dry run.
   */
  only: string | null

  /**
   * Whether to listen to `node:test`, which keeps some failures to itself for a
   * while: in a unit, whether they tell anything about its test file
   * (`BunDryFile.nodeTest`).
   */
  nodeTest: boolean

  /**
   * Whether the project has preloads, so that a plugin of its own may load a
   * switched file.
   */
  plugins: boolean
}
