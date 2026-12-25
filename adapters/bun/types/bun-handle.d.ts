import type { ChildProcess } from 'node:child_process'

import type { ProcessHandle } from '../../shared/types/process-handle'
import type { Diagnostic } from '../../../types/mutant/diagnostic'
import type { BunInvocation } from './bun-invocation'
import type { SourceMarks } from './source-marks'
import type { BunDryFile } from './bun-dry-file'
import type { BunRuntime } from './bun-runtime'

/**
 * What the runs of a session learned.
 */
export interface BunState {
  /**
   * What each test process was started with that gets its unit once it runs.
   */
  invocations: WeakMap<ChildProcess, BunInvocation>

  /**
   * Units whose results mootant could not read (`buildIsolatedFacts`): how
   * many, and what the first one showed; null when there is none.
   */
  odd: { count: number; first: string } | null

  /**
   * Absolute paths of the modules that each test file loaded, by test file.
   */
  modules: Map<string, Set<string>>

  /**
   * Warnings about what the runs found, by message, which closing the session
   * gives.
   */
  warnings: Map<string, Diagnostic>

  /**
   * Switched files that loaded in a process or worker which a test started,
   * where mootant switches nothing, each with the test file of that test.
   */
  children: Map<string, string>

  /**
   * What the last dry run with switched files showed of each test file, by test
   * file.
   */
  dry: Map<string, BunDryFile>

  /**
   * What the lists of inputs share (`collectBunInputs`), so that no file is
   * looked up twice and no path is kept twice.
   */
  inputs: BunInputCache

  /**
   * Switched files whose switched text ran in a dry run of the session.
   */
  served: Set<string>

  /**
   * Absolute path of the switch plan of the last dry run with switched files,
   * or null before one.
   */
  plan: string | null

  /**
   * Reports named so far, which numbers the next one.
   */
  reports: number

  /**
   * Test processes started in the session, which names their out files.
   */
  count: number
}

/**
 * Live session of the Bun adapter: how it starts test processes
 * (`ProcessHandle`) and what its runs learned.
 */
export interface BunHandle extends ProcessHandle {
  /**
   * Values of the project for the variables that Bun gets another value of,
   * which mootant's preload gives back; null for one that the project does not
   * have.
   */
  restore: Record<string, string | null>

  /**
   * Free numbers of test processes, from 1, which stand for those that Bun
   * gives its processes under `--parallel`, or null when the test command does
   * not have the flag.
   */
  slots: Set<number> | null

  /**
   * Flag with which Bun isolates the test files of one process from each other,
   * as the test command has it, or null when it does not.
   */
  isolation: string | null

  /**
   * The project's Bun and the configs of the session.
   */
  runtime: BunRuntime

  /**
   * Real absolute paths of the test files, in the order Bun runs them.
   */
  order: string[]

  /**
   * What the runs of the session learned for later runs.
   */
  state: BunState

  /**
   * Most test processes at once.
   */
  workers: number
}

/**
 * What the lists of inputs of a session share.
 */
interface BunInputCache {
  /**
   * What the text of each module hides, by path.
   */
  sources: Map<string, SourceMarks>

  /**
   * `tsconfig.json` files that decide how the modules of a directory compile,
   * by directory.
   */
  tsconfigs: Map<string, string[]>

  /**
   * `package.json` files that decide the format of the modules of a directory,
   * by directory.
   */
  packages: Map<string, string[]>

  /**
   * The one copy of each path listed so far, by itself.
   */
  paths: Map<string, string>
}
