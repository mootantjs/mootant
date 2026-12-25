/**
 * Module `bun:test` of Bun, as far as the child code uses it.
 */
declare module 'bun:test' {
  /**
   * What Bun tells a hook of the test it runs for.
   */
  export interface BunTask {
    /**
     * State of the test, which changes as it runs.
     */
    result?: {
      /**
       * State of the attempt that runs or ran last.
       */
      state: 'skip' | 'fail' | 'pass' | 'run'

      /**
       * Attempts so far that Bun repeated for a failure.
       */
      retryCount?: number

      /**
       * What the attempts so far threw.
       */
      errors?: unknown[]
    }

    /**
     * Full name of the test, with its suites, joined by `>`; without a trace of
     * a test that has no title.
     */
    fullTestName: string

    /**
     * The same after the path of its file.
     */
    fullName: string

    /**
     * Limit of the test in milliseconds; 0 and everything from 2147483647 on
     * mean no limit.
     */
    timeout?: number

    /**
     * Attempts that Bun may add for a failure.
     */
    retry?: number

    /**
     * Title of the test, or an empty text without one.
     */
    name: string

    /**
     * Name of the test in the process, the same for every attempt.
     */
    id: string
  }

  /**
   * Functions of the module that mootant's code in a test process calls.
   */
  export interface BunTestApi {
    /**
     * Registers a hook around each attempt of a test. Bun reads from the source
     * text of the hook which fixtures its second parameter takes and sets those
     * up first, whether the test wants them or not; a hook without a second
     * parameter gets the context all the same.
     */
    aroundEach(
      hook: (
        run: () => Promise<void>,
        context: BunTestContext,
      ) => Promise<void>,
      options: { timeout: number },
    ): void

    /**
     * Registers a hook that runs after all tests.
     */
    afterAll(hook: () => void, options: { timeout: number }): void

    /**
     * Makes an object whose methods, those of its prototype, check a value.
     */
    expect(value: unknown): object
  }

  /**
   * What Bun gives a hook for the test it runs for. These are accessors of the
   * prototype, so that a fixture of the same name hides one.
   */
  export interface BunTestContext {
    /**
     * Ends the test as a skipped one, by a throw.
     */
    skip(reason: string): void

    /**
     * The test and its state.
     */
    task: BunTask
  }

  export let { aroundEach, afterAll, expect }: BunTestApi
}
