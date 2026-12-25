import { describe, expect, it } from 'vitest'

import { setProjectVariables } from '../../../../adapters/bun/preload/set-project-variables'

describe('setProjectVariables', () => {
  it('gives the variables of the project back', () => {
    let environment: NodeJS.ProcessEnv = {
      BUN_OPTIONS: '--smol',
      PATH: '/bin',
      CI: 'true',
    }
    setProjectVariables(environment, {
      restore: { BUN_OPTIONS: '--smol --preload ./a.ts', CI: null },
      slot: null,
    })

    expect(environment).toStrictEqual({
      BUN_OPTIONS: '--smol --preload ./a.ts',
      PATH: '/bin',
    })
  })

  it('numbers the process under --parallel', () => {
    let environment: NodeJS.ProcessEnv = { JEST_WORKER_ID: '9' }
    setProjectVariables(environment, { restore: {}, slot: 2 })

    expect(environment).toStrictEqual({
      BUN_TEST_WORKER_ID: '2',
      VITEST_WORKER_ID: '2',
      VITEST_POOL_ID: '2',
      JEST_WORKER_ID: '2',
    })
  })
})
