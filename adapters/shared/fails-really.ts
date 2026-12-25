import type { DryFile } from '../../types/adapter/dry-file'
import type { DryTest } from '../../types/adapter/dry-test'

/**
 * Tells whether a test file failed in a dry run without switched files in a way
 * the core counts as real, comparing it with the latest instrumented result of
 * the file, as the core compares its run without switched files with its
 * instrumented one: a test failed in both, or failed here after its file failed
 * outside its tests there, where the test never ran; or the file failed outside
 * its tests here, and failed there too. A test that passed there and fails only
 * here is a flake, as the core leaves it, and so is a file that passed there.
 *
 * @param entry - The test file as the dry run without switched files saw it.
 * @param tests - Tests of that dry run.
 * @param before - What the latest instrumented dry run reported of the file, or
 *   undefined when none did.
 * @returns True when the failure is real.
 */
export function failsReally(
  entry: DryFile,
  tests: readonly DryTest[],
  before: { tests: DryTest[]; entry: DryFile } | undefined,
): boolean {
  let failing = new Set(
    before?.tests.flatMap(test => (test.tries[0]!.failed ? [test.id] : [])),
  )
  let ran = new Set(before?.tests.map(test => test.id))
  let unloaded = before?.entry.loadFailed === true
  return (
    (entry.loadFailed && (unloaded || failing.size > 0)) ||
    tests.some(
      test =>
        test.file === entry.file &&
        test.tries[0]!.failed &&
        (failing.has(test.id) || (!ran.has(test.id) && unloaded)),
    )
  )
}
