import type { Mutant } from '../../types/mutant/mutant'

import { runOnCopies } from './run-on-copies'
import { runByHand } from './run-by-hand'

/**
 * How many times the time limit of a mutant's run the run without a mutant may
 * take: it passes the test files of all mutants at once, and nothing in it is
 * meant to hang.
 */
const ORIGINAL_TIME_FACTOR = 5

/**
 * Settings of the reference run.
 */
interface ReferenceOptions {
  /**
   * Lists the test files that can reach a source file, relative to the root.
   *
   * @param file - Source file of a mutant, relative to the root.
   * @returns Test files the run of that mutant passes to `node`.
   */
  testFiles(file: string): string[]

  /**
   * Variables the runs get over those of the process.
   */
  env?: Record<string, string>

  /**
   * Milliseconds a mutant's run may take before it counts as `Timeout`; the run
   * without a mutant may take five times as long.
   */
  timeout: number

  /**
   * Arguments after `node` and before the test files.
   */
  args: string[]

  /**
   * Node binary that runs the tests.
   */
  node: string
}

/**
 * Verdicts of the reference run.
 */
interface Reference {
  /**
   * `killed`, `survived` or `Timeout` by mutant id.
   */
  verdicts: Map<string, string>

  /**
   * Whether the copy without a mutant passed.
   */
  original: boolean
}

/**
 * Runs a project's tests with a binary and its arguments, once per mutant
 * applied by hand to a copy of the project (`runOnCopies`), and reads the exit
 * code (`runByHand`). A mutant's run passes only the test files that can reach
 * its file, which keeps the reference fast; the run without a mutant passes the
 * test files of all mutants.
 *
 * @param root - Root of the project.
 * @param mutants - Mutants to apply one at a time.
 * @param options - Node binary, its arguments and variables, the test files of
 *   a mutant and the time limit of a run.
 * @returns Whether the untouched copy passed, and a verdict per mutant.
 */
export async function runReference(
  root: string,
  mutants: Mutant[],
  options: ReferenceOptions,
): Promise<Reference> {
  let { testFiles, timeout, args, node, env } = options
  let all = new Set(mutants.flatMap(mutant => testFiles(mutant.file)))
  let { original, verdicts } = await runOnCopies(
    root,
    mutants,
    async (copy, mutant) => {
      let files = mutant === null ? all : testFiles(mutant.file)
      let code = await runByHand(copy, [node, ...args, ...files], {
        timeout: mutant === null ? timeout * ORIGINAL_TIME_FACTOR : timeout,
        env,
      })
      if (code === 'Timeout') {
        return code
      }
      return code === 0 ? 'survived' : 'killed'
    },
  )
  return { original: original === 'survived', verdicts }
}
