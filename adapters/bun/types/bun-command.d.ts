import type { Diagnostic } from '../../../types/mutant/diagnostic'

/**
 * Call of `bun test` as a command line has it.
 */
export interface BunCommand {
  /**
   * Variables the command sets for Bun.
   */
  env: Record<string, string>

  /**
   * Warnings about variables of the command that mootant cannot expand, or
   * about test scripts without a call that it can read.
   */
  diagnostics: Diagnostic[]

  /**
   * Words between `bun` and `test`, all of them flags.
   */
  before: string[]

  /**
   * Words after `test`.
   */
  after: string[]

  /**
   * Bun as the command names it: `bun`, or a path, which is absolute once the
   * folder of the command is known (`findBunCommand`).
   */
  binary: string
}
