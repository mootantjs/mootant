import type { ActiveMutator } from '../../types/mutator/active-mutator'

import { getThrownMessage } from './get-thrown-message'

/**
 * Checks the options of an active mutator with its `meta.validateOptions`. A
 * mutator without one is not checked here: `getOptionsProblem` checks the
 * options of built-in mutators.
 *
 * @param active - Mutator that is on, with its options merged over the default
 *   ones.
 * @param source - Where the setting of the mutator comes from, as the messages
 *   name it, such as the path of the configuration file.
 * @throws Error - When the options are invalid, or when the check itself throws
 *   or returns neither the text of a problem nor null.
 */
export function assertMutatorOptions(
  active: ActiveMutator,
  source: string,
): void {
  let { mutator, options, id } = active
  let { meta } = mutator
  if (!meta.validateOptions) {
    return
  }
  let failure = `Mutator "${id}" failed to check its options in ${source}`
  let problem: unknown
  try {
    problem = meta.validateOptions(options as Record<string, unknown>)
  } catch (error) {
    throw new Error(`${failure}: ${getThrownMessage(error)}`, { cause: error })
  }
  if (problem === null) {
    return
  }
  if (typeof problem !== 'string' || problem === '') {
    /**
     * The promise of an async check may reject, and a rejection that nobody
     * handles ends the process.
     */
    void Promise.resolve(problem).catch(() => {})
    let returned = problem === '' ? 'an empty string' : typeof problem
    throw new TypeError(
      `${failure}: validateOptions must synchronously return the text of a problem or null, not ${returned}.`,
    )
  }
  throw new Error(
    `Invalid configuration in ${source}: the options of "${id}" are invalid: ${problem}`,
  )
}
