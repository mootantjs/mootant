import type { AdapterContext } from '../../../types/adapter/adapter-context'

/**
 * What the start of a session has before it knows Bun.
 */
export interface BunSessionStart {
  /**
   * Context the core started the session with.
   */
  context: AdapterContext

  /**
   * Variables of the test processes, before those of a unit.
   */
  env: NodeJS.ProcessEnv

  /**
   * Process groups of the session that run.
   */
  groups: Set<number>

  /**
   * Absolute path of the folder for the session's own files.
   */
  directory: string
}
