import { beforeAll, afterAll, describe, expect, vi } from 'vitest'

import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { nodeTestAdapter } from '../../../adapters/node-test/index'
import { buildPreload } from '../../helpers/build-preload'

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/node-test/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

/**
 * How the adapter breaks the contract today, by scenario.
 */
let divergences: Parameters<typeof describeAdapterContract>[1] = {
  /**
   * The watchdog of the dry run adds only `--test-timeout` to the budget of a
   * try, not the test's own `{ timeout }`, and names that budget, as
   * `DryRunResult.hung` allows. Step 7 of the architecture plan counts own
   * timeouts in every adapter.
   */
  'own-timeout': {
    pin: observation => {
      expect(observation.hung).toMatchObject([
        { file: 'test/long.test.js', name: 'long > waits 5 s' },
      ])
      expect(observation.hung[0]?.budget).toContain(
        '0.5 s plus the --test-timeout of 1 s',
      )
      expect(observation.error).toContain(
        '"long > waits 5 s" in test/long.test.js did not finish',
      )
    },
    today:
      'stops a test past the budget of a try and --test-timeout in the dry run, naming that budget',
    reference: 'architecture plan, step 7',
  },
  /**
   * The adapter's reporter records a failed suite without the error of its
   * hook, so `hookError` holds the exit code of the file instead of the message
   * of the hook.
   */
  'hook-error': {
    pin: observation => {
      expect(observation).toMatchObject({
        hookErrors: ['The test file failed outside its tests (exit code 1).'],
        cause: 'hook-error',
        timedOut: [false],
        status: 'Killed',
        killedBy: null,
        tried: [],
      })
    },
    today:
      'kills a mutant that fails a suite hook, with the exit code of the file',
    reference: 'IsolatedFacts.hookError',
  },
  /**
   * `timedOut` is always false, so the core takes a suite hook past its own
   * timeout for a failed hook.
   */
  'hook-timeout': {
    pin: observation => {
      expect(observation).toMatchObject({
        cause: 'hook-error',
        timedOut: [false],
        status: 'Killed',
        killedBy: null,
        tried: [],
      })
    },
    today:
      'kills a mutant that keeps a suite hook past its own timeout, as a failed hook',
    reference: 'BUG-604',
  },
}

describe('nodeTestAdapter', () => {
  let built: Awaited<ReturnType<typeof buildPreload>>

  beforeAll(async () => {
    built = await buildPreload('node-test')
    preload.path = built.path
  })

  afterAll(async () => {
    await built.remove()
  })

  describeAdapterContract(
    {
      reference: () => ({
        args: ['--test', '--test-timeout=1000', '--import', './test/setup.js'],
        timeout: 4000,
      }),
      createFileAdapter: name =>
        nodeTestAdapter({ files: [`test/${name}.test.js`] }),
      createAdapter: () => nodeTestAdapter(),
      variant: 'node-test',
    },
    divergences,
  )
})
