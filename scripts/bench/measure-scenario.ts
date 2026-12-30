import type { ScenarioResult, Pair } from './types/scenario-result'
import type { Scenario } from './types/scenario'
import type { Sample } from './types/sample'
import type { Side } from './types/side'

import { compareReports } from './compare-reports.ts'

/**
 * Measured pairs of a scenario.
 */
const PAIRS = 7

/**
 * Measures a scenario on both builds: a warm-up that does not count, then pairs
 * that take turns in which build goes first, so that a drift of the machine
 * hits both alike. A build that cannot run the scenario ends it, not the bench,
 * so the report still has the other ones.
 *
 * @param scenario - Scenario to measure.
 * @param measure - Runs the scenario once on a build.
 * @returns Pairs and what the head reports in another way.
 */
export function measureScenario(
  scenario: Scenario,
  measure: (side: Side) => Sample,
): ScenarioResult {
  let { name } = scenario
  try {
    let pairs = measurePairs(scenario, measure)
    return {
      differences: comparePairs(scenario, pairs),
      problem: null,
      pairs,
      name,
    }
  } catch (error) {
    return {
      problem: (error as Error).message,
      differences: [],
      pairs: [],
      name,
    }
  }
}

/**
 * Runs the warm-up and the pairs.
 *
 * @param scenario - Scenario to measure.
 * @param measure - Runs the scenario once on a build.
 * @returns Pairs in the order they ran.
 * @throws {Error} When a run fails or takes another test runner.
 */
function measurePairs(
  scenario: Scenario,
  measure: (side: Side) => Sample,
): Pair[] {
  /**
   * Runs the scenario once and names the build in an error.
   *
   * @param side - Build to run.
   * @returns Measured run.
   */
  function run(side: Side): Sample {
    try {
      let sample = measure(side)
      let { runner } = scenario
      if (runner && !sample.runs.startsWith(`${runner}: `)) {
        throw new Error(`The tests did not run with ${runner}: ${sample.runs}.`)
      }
      return sample
    } catch (error) {
      throw new Error(`The ${side}: ${(error as Error).message}`, {
        cause: error,
      })
    }
  }

  run('base')
  run('head')
  let pairs: Pair[] = []
  for (let index = 0; index < PAIRS; index++) {
    if (index % 2 === 0) {
      let base = run('base')
      pairs.push({ head: run('head'), order: 'AB', base })
    } else {
      let head = run('head')
      pairs.push({ base: run('base'), order: 'BA', head })
    }
  }
  return pairs
}

/**
 * Compares what the builds reported.
 *
 * @param scenario - Measured scenario.
 * @param pairs - Pairs of the scenario.
 * @returns Differences, each once.
 * @throws {Error} When the base gives nothing steady to compare with.
 */
function comparePairs(scenario: Scenario, pairs: Pair[]): string[] {
  let { base, head } = pairs[0]!
  if (
    scenario.cache === 'full' &&
    !base.runs.endsWith(`: cached ${base.mutants.size}`)
  ) {
    throw new Error(`The base does not reuse every result: ${base.runs}.`)
  }
  let [change] = pairs.flatMap(pair => compareReports(base, pair.base))
  if (change) {
    throw new Error(`The base changes from run to run: ${change}.`)
  }
  let differences = new Set([
    ...compareReports(base, head),
    ...pairs
      .flatMap(pair => compareReports(head, pair.head))
      .map(difference => `changes from run to run: ${difference}`),
  ])
  return [...differences]
}
