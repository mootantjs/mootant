import { describe, expect, it } from 'vitest'

import { createBunConfigs } from '../../../adapters/bun/create-bun-configs'

describe('createBunConfigs', () => {
  it('replaces the preloads and keeps every other setting', () => {
    let config = {
      test: { concurrentTestGlob: '*', preload: './setup.ts', root: 'src' },
      define: { DEBUG: 'false' },
      preload: ['./app.ts'],
    }

    expect(
      createBunConfigs(config, ['/m/preload.js', './setup.ts'], '/m/list.js'),
    ).toStrictEqual({
      unit: {
        test: {
          preload: ['/m/preload.js', './setup.ts'],
          concurrentTestGlob: '*',
          root: 'src',
        },
        define: { DEBUG: 'false' },
        preload: ['./app.ts'],
      },
      list: {
        test: { preload: ['/m/list.js'], concurrentTestGlob: '*', root: 'src' },
        define: { DEBUG: 'false' },
        preload: ['./app.ts'],
      },
    })
  })

  it.each([
    'coveragePathIgnorePatterns',
    'coverageThreshold',
    'onlyFailures',
    'rerunEach',
    'randomize',
    'coverage',
    'reporter',
    'seed',
  ])('leaves %s out of both', key => {
    expect(createBunConfigs({ test: { [key]: 1 } }, [], 'list')).toStrictEqual({
      list: { test: { preload: ['list'] } },
      unit: { test: { preload: [] } },
    })
  })

  it.each(['environment', 'globals', 'reactCompiler', 'retry'])(
    'leaves %s, which changes what a test sees, out of the config of the listing',
    key => {
      expect(
        createBunConfigs({ test: { [key]: 1 } }, [], 'list'),
      ).toStrictEqual({
        unit: { test: { preload: [], [key]: 1 } },
        list: { test: { preload: ['list'] } },
      })
    },
  )

  it('leaves the ignored paths to the listing, as Bun holds them against a file named by its path too', () => {
    expect(
      createBunConfigs({ test: { pathIgnorePatterns: 'e2e' } }, [], 'list'),
    ).toStrictEqual({
      list: { test: { pathIgnorePatterns: 'e2e', preload: ['list'] } },
      unit: { test: { preload: [] } },
    })
  })

  it('makes them out of a config without test settings', () => {
    expect(createBunConfigs({}, ['a'], 'list')).toStrictEqual({
      list: { test: { preload: ['list'] } },
      unit: { test: { preload: ['a'] } },
    })
  })
})
