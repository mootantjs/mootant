/**
 * What a session said every verdict depends on (`CacheInputs`), as the cache
 * uses and saves it: nothing but the members it needs, with a hash in place of
 * the settings, which may hold secrets, such as the value of a variable.
 */
export interface HashedInputs {
  /**
   * Hashes of the environment variables test files see, by name, for each
   * project of the test runner by name; empty when the session gave none.
   */
  environment: Record<string, Record<string, string>>

  /**
   * Absolute paths where the test runner looks for test files; missing when the
   * session gave none.
   */
  searched?: string[]

  /**
   * SHA-256 of the settings that change verdicts, in hex.
   */
  settings: string

  /**
   * Absolute paths of the files the test runner reads itself.
   */
  files: string[]
}
