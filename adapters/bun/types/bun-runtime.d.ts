/**
 * The project's Bun and the session's configs for it (`prepareBun`).
 */
export interface BunRuntime {
  /**
   * Absolute path of the config of the test processes.
   */
  unitConfig: string

  /**
   * Absolute path of the config of the listing.
   */
  listConfig: string

  /**
   * Modules that Bun loads before each test file, as the project names them.
   */
  preloads: string[]

  /**
   * Commit that this Bun was built from.
   */
  revision: string

  /**
   * Version, such as `1.5.0`.
   */
  version: string

  /**
   * Absolute paths of the preloads that Bun finds.
   */
  setup: string[]

  /**
   * Whether the project's config names macros, which Bun runs as it compiles a
   * module that imports one.
   */
  macros: boolean

  /**
   * Absolute path of the binary, past the shim of a version manager.
   */
  binary: string

  /**
   * Absolute path of the project's config, which may be missing.
   */
  config: string
}
