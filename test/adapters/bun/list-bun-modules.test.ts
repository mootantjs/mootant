import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { listBunModules } from '../../../adapters/bun/list-bun-modules'
import { getChildPath } from '../../../adapters/bun/get-child-path'
import { createBunEnd } from '../../helpers/create-bun-end'

/**
 * Folder of the session of the tests.
 */
const DIRECTORY = '/w/bun'

describe('listBunModules', () => {
  it('lists each loaded file once, without the query of an import, those whose switched text ran and those that only the cache of modules has', () => {
    expect(
      listBunModules(
        [
          { kind: 'start', early: [], time: 0 },
          { file: '/p/a.test.ts', kind: 'load' },
          { file: '/p/a.ts?raw&x=1', kind: 'load' },
          { file: '/p/a.ts', kind: 'load' },
          { file: 'virtual:data', kind: 'load' },
          { file: '/p/b.ts', kind: 'served' },
          createBunEnd({ required: ['/p/addon.node', '/p/c.ts?1'] }),
        ],
        DIRECTORY,
      ),
    ).toStrictEqual(
      new Set([
        '/p/addon.node',
        '/p/a.test.ts',
        '/p/a.ts',
        '/p/b.ts',
        '/p/c.ts',
      ]),
    )
  })

  it("leaves out mootant's own modules, but not those of a project beside them", () => {
    let root = path.resolve(import.meta.dirname, '../../..')
    let fixture = path.join(root, 'test/fixtures/a.ts')
    let library = path.join(root, 'node_modules/a/index.js')

    expect(
      listBunModules(
        [
          { file: '/w/bun/last-0.js', kind: 'load' },
          { file: fixture, kind: 'load' },
          createBunEnd({
            required: [
              path.join(root, 'core/runtime/runtime-global.ts'),
              getChildPath('preload'),
              library,
            ],
          }),
        ],
        DIRECTORY,
      ),
    ).toStrictEqual(new Set([fixture, library]))
  })
})
