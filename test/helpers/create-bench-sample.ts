import type { BenchMutant } from '../../scripts/bench/types/bench-report'
import type { Sample } from '../../scripts/bench/types/sample'

/**
 * Creates a measured run of the bench with one killed mutant.
 *
 * @param overrides - Fields to replace, `mutant` with those of the mutant.
 * @returns Measured run.
 */
export function createBenchSample(
  overrides: { mutant?: Partial<BenchMutant> } & Partial<Sample> = {},
): Sample {
  let { mutant, ...fields } = overrides
  return {
    mutants: new Map([
      [
        'a1b2c3',
        {
          verdict: 'Killed, assertion, test/price.test.js',
          mutator: 'comparison-operator',
          place: 'src/price.js:2:10',
          status: 'Killed',
          ...mutant,
        },
      ],
    ]),
    runs: 'dry 1, isolated 1',
    memory: 73 * 1024,
    stdout: 7749,
    ms: 100,
    ...fields,
  }
}
