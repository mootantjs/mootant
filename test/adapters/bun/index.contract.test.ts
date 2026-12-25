import { beforeEach, describe } from 'vitest'

import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { createBunScope } from '../../helpers/create-bun-scope'
import { getBunBinary } from '../../helpers/get-bun-binary'
import { bunAdapter } from '../../../adapters/bun/index'

let { clearVariables } = createBunScope()

describe('bunAdapter', () => {
  describe('contract', () => {
    beforeEach(clearVariables)

    describeAdapterContract({
      reference: () => ({
        args: ['test', '--timeout=1000'],
        binary: getBunBinary(),
        timeout: 10_000,
      }),
      createFileAdapter: name =>
        bunAdapter({ command: `bun test --timeout=1000 test/${name}.test.js` }),
      createAdapter: () => bunAdapter(),
      variant: 'bun',
    })
  })
})
