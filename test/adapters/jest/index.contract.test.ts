import { beforeEach, describe, expect } from 'vitest'

import { createJestReferenceArguments } from '../../helpers/create-jest-reference-arguments'
import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { createJestScope } from '../../helpers/create-jest-scope'
import { getJestMajors } from '../../helpers/get-jest-majors'
import { jestAdapter } from '../../../adapters/jest/index'

let { clearVariables } = createJestScope()

/**
 * How the adapter breaks the contract today, by scenario. Its tracker records a
 * failed or timed out `beforeAll`, but the adapter counts it on the tests under
 * it, as plain Jest does, and keeps only `afterAll` for the whole unit, so the
 * core gets the failed try of a test that never ran instead of a failed suite
 * hook.
 */
let divergences: Parameters<typeof describeAdapterContract>[1] = {
  /**
   * A suite hook past its own timeout times out the first test of its suite,
   * without `timedOut` and `hookError` of the unit: the status and cause are
   * right, but the test takes the blame.
   */
  'hook-timeout': {
    pin: observation => {
      expect(observation).toMatchObject({
        killedBy: 'delay > is ready',
        tried: ['delay > is ready'],
        cause: 'time-limit',
        hookErrors: [null],
        timedOut: [false],
        status: 'Timeout',
      })
    },
    today:
      'times out a mutant that keeps a suite hook past its own timeout by its first test',
    reference: 'IsolatedFacts.timedOut',
  },
  /**
   * A failed suite hook kills the mutant by an assertion of the first test of
   * its suite, without `hookError`.
   */
  'hook-error': {
    pin: observation => {
      expect(observation).toMatchObject({
        killedBy: 'store > keeps a value',
        tried: ['store > keeps a value'],
        hookErrors: [null],
        cause: 'assertion',
        timedOut: [false],
        status: 'Killed',
      })
    },
    today:
      'kills a mutant that fails a suite hook by an assertion of its first test',
    reference: 'IsolatedFacts.hookError',
  },
}

describe('jestAdapter', () => {
  describe.each(getJestMajors())('contract on Jest %i', major => {
    beforeEach(clearVariables)

    describeAdapterContract(
      {
        reference: root => ({
          args: [
            '--experimental-vm-modules',
            ...createJestReferenceArguments(root),
          ],
          timeout: 20_000,
        }),
        createFileAdapter: name =>
          jestAdapter({
            command: `NODE_OPTIONS=--experimental-vm-modules jest test/${name}.test.js`,
          }),
        createParallelAdapter: () => jestAdapter({ freshWorkers: true }),
        packages: { jest: major === 30 ? 'jest' : 'jest-29' },
        createAdapter: () => jestAdapter(),
        variant: 'jest',
      },
      divergences,
    )
  })
})
