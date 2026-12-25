import type { Diagnostic } from '../../../types/mutant/diagnostic'

/**
 * Words of a `bun test` command by what mootant does with them
 * (`sortBunFlags`).
 */
export interface BunFlags {
  /**
   * Warnings about flags that mootant leaves out.
   */
  diagnostics: Diagnostic[]

  /**
   * Number that `--parallel` gives, or null without one.
   */
  processes: number | null

  /**
   * Flag with which Bun isolates the test files of one process from each other,
   * or null when it does not.
   */
  isolation: string | null

  /**
   * Folder that `--cwd` names, or null without the flag.
   */
  folder: string | null

  /**
   * Config file that `--config` or `-c` names last, or null without one.
   */
  config: string | null

  /**
   * Modules that Bun loads before a test file, in the order it takes them.
   */
  preloads: string[]

  /**
   * Whether the command has `--parallel`, under which Bun numbers its
   * processes.
   */
  parallel: boolean

  /**
   * Flags that only choose test files.
   */
  choice: string[]

  /**
   * Flags kept before the word `test`.
   */
  before: string[]

  /**
   * Paths and filters of test files.
   */
  files: string[]

  /**
   * Flags kept after the word `test`.
   */
  after: string[]
}
