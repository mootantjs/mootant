/**
 * Settings of `bunAdapter()`, which runs mutants with the project's Bun.
 */
export interface BunAdapterOptions {
  /**
   * Extra environment variables of the test processes.
   */
  env?: Record<string, string>

  /**
   * Test command as a `package.json` script has it, one call of `bun test` such
   * as `bun test --timeout 10000 src`; it is parsed, never run. Found in the
   * test scripts of `package.json` when omitted.
   */
  command?: string
}
