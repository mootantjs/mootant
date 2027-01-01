import type { IsolatedFacts } from '../../types/adapter/isolated-result'

import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * Adds to what units read the files that transformers, test environments, test
 * runners and the projects' own resolvers read in isolated units and checks but
 * in no dry run (`state.lateTransforms`). Units that share a list of
 * dependencies still do after it.
 *
 * @param units - Facts of the units.
 * @param late - Absolute paths of those files.
 * @returns The facts, copied where a unit with inputs gets more of them.
 */
export function addLateTransforms(
  units: readonly IsolatedFacts[],
  late: ReadonlySet<string>,
): IsolatedFacts[] {
  let lists = new Map<string[], string[]>()
  return units.map(facts => {
    let { inputs } = facts
    if (!inputs || late.size === 0) {
      return facts
    }
    let { dependencies } = inputs
    let list =
      lists.get(dependencies) ??
      [...new Set([...dependencies, ...late])].toSorted(compareCodeUnits)
    lists.set(dependencies, list)
    return { ...facts, inputs: { ...inputs, dependencies: list } }
  })
}
