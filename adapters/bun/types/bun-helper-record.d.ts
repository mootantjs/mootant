/**
 * The project's config.
 */
export interface BunConfigRecord {
  /**
   * Files of the preloads, in the same order; null for one that Bun does not
   * find.
   */
  files: (string | null)[]

  /**
   * Modules that Bun loads before each test file, as written: those of the
   * config, then those of the test command.
   */
  preloads: string[]

  /**
   * The config, with the plugins of `[serve.static]` as absolute paths.
   */
  config: BunConfig

  /**
   * Kind of the last record: Bun read the config.
   */
  kind: 'config'
}

/**
 * Content of a `bunfig.toml`, as far as mootant reads it.
 */
export interface BunConfig {
  /**
   * Settings of `bun test`.
   */
  test?: { preload?: string[] | string } & Record<string, unknown>

  /**
   * Settings of `Bun.serve`, of which only the plugins are paths that start
   * from the folder of the config.
   */
  serve?: { static?: { plugins?: string[] | string } }

  /**
   * Every other setting.
   */
  [name: string]: unknown
}

/**
 * What Bun tells of itself, before it reads the config, so that an older Bun
 * tells it too.
 */
export interface BunRuntimeRecord {
  /**
   * Commit that this Bun was built from.
   */
  revision: string

  /**
   * Kind of the first record: Bun runs mootant's helper.
   */
  kind: 'runtime'

  /**
   * Version, such as `1.5.0`.
   */
  version: string

  /**
   * Absolute path of the binary that runs, past the shim of a version manager.
   */
  binary: string
}

/**
 * An answer of the project's Bun at the start of a session.
 */
export type BunHelperRecord =
  BunRuntimeRecord | BunConfigRecord | BunFailedRecord

/**
 * Why the config cannot be read.
 */
interface BunFailedRecord {
  /**
   * Message of the error.
   */
  message: string

  /**
   * Kind of the last record: the config cannot be read or parsed.
   */
  kind: 'failed'
}
