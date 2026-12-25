import type { DryFile } from '../../../types/adapter/dry-file'
import type { DryTest } from '../../../types/adapter/dry-test'

/**
 * What the last dry run with switched files showed of one test file.
 */
export interface BunDryFile {
  /**
   * Switched files that the test file loaded with their original text.
   */
  past: readonly string[]

  /**
   * Exit code of the process, null when a signal ended it. Where it is not 0
   * without a mutant, the code of a unit tells nothing.
   */
  code: number | null

  /**
   * Whether the file has tests of `node:test`, none of which told of a failure
   * that it let pass, as it does for a subtest marked as todo.
   */
  nodeTest: boolean

  /**
   * Tests of the file, as the core got them.
   */
  tests: DryTest[]

  /**
   * Whether the units of the file run every test: when its code changed files
   * (`UnitEndRecord.writes`), or Bun expects a test to fail, such as
   * `test.failing`, whose failure is none.
   */
  whole: boolean

  /**
   * The test file as the core got it. Its `covers` are the sites that ran
   * outside tests.
   */
  entry: DryFile

  /**
   * Milliseconds that the process ran.
   */
  time: number
}
