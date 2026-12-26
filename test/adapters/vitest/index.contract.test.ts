import { beforeAll, afterAll, describe, vi } from 'vitest'
import path from 'node:path'

import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { buildVitestHost } from '../../helpers/build-vitest-host'
import { vitestAdapter } from '../../../adapters/vitest/index'

/**
 * The built module that the processes of the sessions run.
 */
let host: Awaited<ReturnType<typeof buildVitestHost>>

vi.mock(import('../../../adapters/vitest/get-host-path'), () => ({
  getHostPath: () => host.path,
}))

describe('vitestAdapter', () => {
  beforeAll(async () => {
    host = await buildVitestHost()
  }, 60_000)

  afterAll(async () => {
    await host.remove()
  })

  describeAdapterContract({
    reference: root => ({
      args: [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run'],
      timeout: 20_000,
    }),
    createFileAdapter: name =>
      vitestAdapter({ config: `vitest.${name}.config.js` }),
    createAdapter: () => vitestAdapter(),
    packages: { vitest: 'vitest' },
    keepsTestIds: true,
    variant: 'vitest',
  })
})
