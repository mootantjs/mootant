/**
 * What the start of a session asks the project's Bun (`readBunConfig`).
 */
export interface BunHelperRequest {
  /**
   * Whether the config file may be missing, as the one Bun looks for by itself.
   */
  optional: boolean

  /**
   * Modules that the test command preloads, as written.
   */
  modules: string[]

  /**
   * Absolute path of the config file.
   */
  config: string

  /**
   * Absolute path of the project root, from which preloads resolve.
   */
  root: string

  /**
   * Absolute path of the file the answers go to, one JSON line each.
   */
  out: string
}
