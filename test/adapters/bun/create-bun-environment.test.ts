import { describe, expect, it } from 'vitest'

import { createBunEnvironment } from '../../../adapters/bun/create-bun-environment'

describe('createBunEnvironment', () => {
  it('gives a later source the last word and Bun the values it needs, and keeps those of the project', () => {
    expect(
      createBunEnvironment(
        { BUN_OPTIONS: '--smol', PATH: '/bin', MODE: 'a', CI: '1' },
        { MODE: 'b' },
        { LEVEL: 'c' },
      ),
    ).toStrictEqual({
      env: {
        BUN_ENABLE_CRASH_REPORTING: '0',
        SCREWDRIVER: 'true',
        PATH: '/bin',
        LEVEL: 'c',
        MODE: 'b',
        CI: '1',
      },
      project: {
        BUN_OPTIONS: '--smol',
        PATH: '/bin',
        LEVEL: 'c',
        MODE: 'b',
        CI: '1',
      },
      restore: {
        BUN_ENABLE_CRASH_REPORTING: null,
        BUN_OPTIONS: '--smol',
        SCREWDRIVER: null,
      },
    })
  })

  it('gives back only what differs, so that a value of an .env file stays', () => {
    expect(
      createBunEnvironment({
        BUN_ENABLE_CRASH_REPORTING: '',
        SCREWDRIVER: 'true',
      }).restore,
    ).toStrictEqual({ BUN_ENABLE_CRASH_REPORTING: '' })
  })

  it.each(['', '0', 'False', 'no', 'OFF'])(
    'starts Bun without a CI of %j, with which it would write new snapshots',
    value => {
      let { restore, project, env } = createBunEnvironment({ CI: value })

      expect(env).not.toHaveProperty('CI')
      expect([restore['CI'], project['CI']]).toStrictEqual([value, value])
    },
  )

  it.each(['1', 'local', ' false '])(
    'starts Bun with a CI of %j, of which the values of an .env file may be made',
    value => {
      let { restore, env } = createBunEnvironment({ CI: value })

      expect(env['CI']).toBe(value)
      expect(restore).not.toHaveProperty('CI')
    },
  )

  it("leaves out mootant's variables, those that start Bun's inspector and those without a value", () => {
    let { restore, project, env } = createBunEnvironment({
      BUN_INSPECT_CONNECT_TO: 'ws://127.0.0.1:1',
      BUN_INSPECT_NOTIFY: 'unix:///a',
      BUN_INSPECT_PRELOAD: './a.ts',
      MOOTANT_UNIT_FD: '3',
      BUN_INSPECT: '1',
      GONE: undefined,
      MOOTANT_X: '',
    })

    expect(project).toStrictEqual({ BUN_INSPECT_PRELOAD: './a.ts' })
    expect(restore['BUN_INSPECT_PRELOAD']).toBe('./a.ts')
    expect(Object.keys(env).toSorted()).toStrictEqual([
      'BUN_ENABLE_CRASH_REPORTING',
      'SCREWDRIVER',
    ])
  })
})
