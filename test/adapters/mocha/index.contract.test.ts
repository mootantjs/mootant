import { beforeEach, beforeAll, describe, afterAll, vi } from 'vitest'
import path from 'node:path'

import { describeAdapterContract } from '../../helpers/describe-adapter-contract'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { getMochaMajors } from '../../helpers/get-mocha-majors'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/mocha/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

let { clearVariables } = createMochaScope()

describe('mochaAdapter', () => {
  let built = { remove: () => Promise.resolve(), path: '' }

  beforeAll(async () => {
    built = await buildPreload('mocha')
    preload.path = built.path
  }, 60_000)

  afterAll(async () => {
    await built.remove()
  })

  describe.each(getMochaMajors())('contract on Mocha %i', major => {
    beforeEach(clearVariables)

    describeAdapterContract({
      reference: root => ({
        args: [path.join(root, 'node_modules/mocha/bin/mocha.js')],
        timeout: 10_000,
      }),
      packages: {
        mocha: { 10: 'mocha-10', 11: 'mocha-11', 12: 'mocha' }[major],
      },
      createFileAdapter: name =>
        mochaAdapter({ command: `mocha test/${name}.test.js` }),
      createAdapter: () => mochaAdapter(),
      variant: 'mocha',
    })
  })
})
