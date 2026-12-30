/**
 * Command that the bench measures on both builds.
 */
export interface Scenario {
  /**
   * State of the cache before every run: `empty`, or `full` of the results of
   * the run before, which the base has to reuse. The scenario does not depend
   * on the cache when omitted.
   */
  cache?: 'empty' | 'full'

  /**
   * Arguments of mootant.
   */
  command: string[]

  /**
   * Test runner that both builds have to take for the project. A list has none.
   */
  runner?: string

  /**
   * Folder of the project that mootant runs in, inside the checkout.
   */
  project: string

  /**
   * Name in the report.
   */
  name: string
}
