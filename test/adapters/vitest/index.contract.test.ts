import { describe } from 'vitest'
import path from 'node:path'

import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { vitestAdapter } from '../../../adapters/vitest/index'

describe('vitestAdapter', () => {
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
