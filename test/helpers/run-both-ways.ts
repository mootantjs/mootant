import type { TestAdapter } from '../../types/adapter/test-adapter'
import type { MutantResult } from '../../types/run/mutant-result'
import type { RunEvent } from '../../types/run/run-event'
import type { Mutant } from '../../types/mutant/mutant'
import type { runReference } from './run-reference'

import { classifyVerdict } from './classify-verdict'
import { runMutants } from '../../core/run-mutants'
import { createBuiltIns } from './create-built-ins'
import { describeMutant } from './describe-mutant'

/**
 * Verdicts by hand, as `runReference` gives them.
 */
type Reference = Awaited<ReturnType<typeof runReference>>

/**
 * Runs the mutants of a project with mootant, then gets their verdicts by hand,
 * from plain runs of the test runner on copies with each mutant applied, and
 * pairs the two. The callers say how the plain runs go for their test runner.
 * Mootant's run checks no types of survivors, so its verdicts are those of the
 * tests alone, as the plain runs give them.
 *
 * @param root - Root of the project.
 * @param options - How both runs go.
 * @param options.reference - Verdicts by hand of an earlier run of the same
 *   mutants, or how to get them for the mutants of this run.
 * @param options.adapter - Adapter that runs the mutants, under its own name.
 * @param options.concurrency - Workers of mootant's run, or null for the
 *   project's own; 2 when omitted.
 * @param options.onProgress - Receives the events of mootant's run.
 * @param options.parallelUnits - Whether mootant's run asks for parallel units.
 * @param options.paths - Files to mutate; `src` when omitted.
 * @param options.fast - Whether mootant's run asks for fast mode.
 * @returns Mootant's run, the verdicts by hand, whether the copy without a
 *   mutant passed by hand, and a row per mutant: its description, its verdict
 *   reduced by `classifyVerdict` and its verdict by hand.
 */
export async function runBothWays(
  root: string,
  options: {
    reference: ((mutants: Mutant[]) => Promise<Reference>) | Reference
    onProgress?(event: RunEvent): void
    concurrency?: number | null
    parallelUnits?: boolean
    adapter: TestAdapter
    paths?: string[]
    fast?: boolean
  },
): Promise<{
  rows: { reference: string; verdict: string; mutant: string }[]
  result: Awaited<ReturnType<typeof runMutants>>
  reference: Reference
  original: boolean
}> {
  let { concurrency = 2, adapter } = options
  let result = await runMutants({
    builtIns: createBuiltIns(adapter.name, adapter),
    ...(concurrency !== null && { concurrency }),
    parallelUnits: options.parallelUnits,
    paths: options.paths ?? ['src'],
    onProgress: options.onProgress,
    fast: options.fast,
    typecheck: false,
    cache: false,
    cwd: root,
  })
  let reference =
    typeof options.reference === 'function' ?
      await getReference(options.reference, result.results)
    : options.reference
  return {
    rows: result.results.map(entry => ({
      reference: reference.verdicts.get(entry.mutant.id)!,
      verdict: classifyVerdict(entry),
      mutant: describeMutant(entry),
    })),
    original: reference.original,
    reference,
    result,
  }
}

/**
 * Gets the verdicts by hand of the mutants of mootant's run. A plain run can
 * fail by chance, so a kill by hand that mootant's run does not share counts
 * only once a second plain run fails too, as mootant confirms its own kills. A
 * mutant that mootant wrongly lets survive fails that run as well.
 *
 * @param run - Gets the verdicts by hand of mutants.
 * @param results - Verdicts of mootant's run.
 * @returns A verdict by hand per mutant, and whether the copy without a mutant
 *   passed.
 */
async function getReference(
  run: (mutants: Mutant[]) => Promise<Reference>,
  results: MutantResult[],
): Promise<Reference> {
  let { original, verdicts } = await run(results.map(entry => entry.mutant))
  let doubted = results.filter(
    entry =>
      verdicts.get(entry.mutant.id) === 'killed' &&
      classifyVerdict(entry) !== 'killed',
  )
  if (doubted.length === 0) {
    return { original, verdicts }
  }
  let second = await run(doubted.map(entry => entry.mutant))
  return { verdicts: new Map([...verdicts, ...second.verdicts]), original }
}
