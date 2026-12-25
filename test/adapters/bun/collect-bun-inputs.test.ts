import { afterEach, describe, expect, it, vi } from 'vitest'
import { rm } from 'node:fs/promises'

import type { BunRuntime } from '../../../adapters/bun/types/bun-runtime'
import type { BunRecord } from '../../../adapters/bun/types/bun-record'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'

import { collectBunInputs } from '../../../adapters/bun/collect-bun-inputs'
import { checkSourceText } from '../../../adapters/bun/check-source-text'
import { createBunHandle } from '../../helpers/create-bun-handle'
import { createBunEnd } from '../../helpers/create-bun-end'

vi.mock(import('../../../adapters/bun/check-source-text'), () => ({
  checkSourceText: vi.fn(() => ({
    variables: false,
    files: false,
    bun: false,
  })),
}))

/**
 * Session of the current test.
 */
let handle: BunHandle

/**
 * Collects the inputs of `/p/test/a.test.ts`, which loads `/p/src/a.ts`.
 *
 * @param input - What differs from a process that read nothing else.
 * @param input.end - Fields of its end record, or null without one.
 * @param input.records - What it recorded besides.
 * @param input.runtime - Fields of the project's Bun.
 * @returns The inputs.
 */
async function collect(
  input: {
    end?: Parameters<typeof createBunEnd>[0] | null
    runtime?: Partial<BunRuntime>
    records?: BunRecord[]
  } = {},
): Promise<ReturnType<typeof collectBunInputs>> {
  let { records = [], runtime = {}, end = {} } = input
  handle = await createBunHandle({ switched: [], files: [] })
  Object.assign(handle.runtime, runtime)
  return collectBunInputs(
    handle,
    [
      { kind: 'start', early: [], time: 0 },
      { file: '/p/src/a.ts?raw', kind: 'load' },
      ...records,
      ...(end === null ? [] : [createBunEnd(end)]),
    ],
    '/p/test/a.test.ts',
  )
}

describe('collectBunInputs', () => {
  afterEach(async () => {
    vi.mocked(checkSourceText).mockClear()
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it('lists the modules, the files that the code read, what decides how the modules load, and the snapshots', async () => {
    let inputs = await collect({
      end: {
        required: ['/p/addon.node'],
        files: ['/p/data.json'],
        environment: ['MODE'],
        modified: ['/p/out'],
      },
    })

    expect(inputs!.dependencies).toStrictEqual([
      '/jsconfig.json',
      '/p/addon.node',
      '/p/data.json',
      '/p/jsconfig.json',
      '/p/package.json',
      '/p/src/a.ts',
      '/p/src/jsconfig.json',
      '/p/src/package.json',
      '/p/src/tsconfig.json',
      '/p/test/__snapshots__/a.test.ts.snap',
      '/p/test/a.test.ts',
      '/p/test/jsconfig.json',
      '/p/test/package.json',
      '/p/test/tsconfig.json',
      '/p/tsconfig.json',
      '/package.json',
      '/tsconfig.json',
    ])
    expect(inputs).toMatchObject({
      modified: ['/p/out', '/p/test/__snapshots__/a.test.ts.snap'],
      environment: ['MODE'],
    })
    expect(
      vi
        .mocked(checkSourceText)
        .mock.calls.map(([file]) => file)
        .toSorted(),
    ).toStrictEqual(['/p/addon.node', '/p/src/a.ts', '/p/test/a.test.ts'])
  })

  it.each([
    [['MODE', '*'], ['MODE'], [{ variables: true, bun: true }, {}]],
    [['MODE', '*'], ['MODE'], [{ variables: true }, { bun: true }]],
    [
      ['*', 'MODE'],
      ['*', 'MODE'],
      [{ bun: true }, { variables: true }],
    ],
    [['MODE'], ['MODE'], [{ variables: true }, {}]],
    [['MODE'], ['MODE'], [{}, { bun: true }]],
  ])(
    'gives the variables %j where the code read %j and the modules tell %j',
    async (variables, environment, [first, second]) => {
      let none = { variables: false, files: false, bun: false }
      vi.mocked(checkSourceText)
        .mockReturnValueOnce({ ...none, ...first })
        .mockReturnValueOnce({ ...none, ...second })

      await expect(collect({ end: { environment } })).resolves.toMatchObject({
        environment: variables,
      })
    },
  )

  it.each<[string, Parameters<typeof collect>[0]]>([
    ['the process did not reach its end', { end: null }],
    ['the code read what cannot be told', { records: [{ kind: 'unknown' }] }],
    ["the project's config names macros", { runtime: { macros: true } }],
  ])('cannot tell the inputs when %s', async (_when, input) => {
    await expect(collect(input)).resolves.toBeNull()
    expect(vi.mocked(checkSourceText)).not.toHaveBeenCalled()
  })

  it('cannot tell the inputs when Bun read files as it compiled a module', async () => {
    vi.mocked(checkSourceText).mockReturnValueOnce({
      variables: false,
      files: true,
      bun: false,
    })

    await expect(collect()).resolves.toBeNull()
  })
})
