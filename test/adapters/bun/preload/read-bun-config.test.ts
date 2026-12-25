// spell-checker:ignore FEFF
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunHelperRequest } from '../../../../adapters/bun/types/bun-helper-request'

import { readBunConfig } from '../../../../adapters/bun/preload/read-bun-config'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Character that can start a file to tell its encoding.
 */
const BYTE_ORDER_MARK = '\u{FEFF}'

/**
 * The object `Bun`, whose parsers read JSON and remember what they read.
 */
let bun = createFakeBun({
  JSONC: { parse: vi.fn((text: string) => JSON.parse(text) as unknown) },
  TOML: { parse: vi.fn((text: string) => JSON.parse(text) as unknown) },
})

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Asks for a config in the directory.
 *
 * @param request - What differs from a request for its `bunfig.toml`, without
 *   which there are no settings.
 * @returns The records.
 */
async function read(
  request: Partial<BunHelperRequest> = {},
): Promise<unknown[]> {
  let out = path.join(directory, 'out.jsonl')
  readBunConfig(bun, {
    config: path.join(directory, 'bunfig.toml'),
    optional: true,
    modules: [],
    root: '/p',
    out,
    ...request,
  })
  let lines = (await readFile(out, 'utf8')).trim().split('\n')
  return lines.map((line): unknown => JSON.parse(line))
}

describe('readBunConfig', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-config-'))
  })

  afterEach(async () => {
    vi.mocked(bun.TOML.parse).mockClear()
    vi.mocked(bun.JSONC.parse).mockClear()
    await rm(directory, { recursive: true, force: true })
  })

  it('tells which Bun runs it, then the config with the modules to preload and their files from the root', async () => {
    let config = { test: { preload: ['./setup.ts', 'pkg'], root: 'src' } }
    await writeFile(path.join(directory, 'bunfig.toml'), JSON.stringify(config))

    await expect(read({ modules: ['./more.ts'] })).resolves.toStrictEqual([
      {
        binary: process.execPath,
        revision: '9749a871a',
        version: '1.5.0',
        kind: 'runtime',
      },
      {
        files: [
          path.resolve('/p', 'setup.ts'),
          null,
          path.resolve('/p', 'more.ts'),
        ],
        preloads: ['./setup.ts', 'pkg', './more.ts'],
        kind: 'config',
        config,
      },
    ])
    expect(bun.TOML.parse).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(config),
    )
  })

  it('takes a config that names one module, and reads any other file as JSON with comments', async () => {
    let config = { test: { preload: './setup.ts' } }
    let file = path.join(directory, 'config.json')
    await writeFile(file, JSON.stringify(config))

    await expect(
      read({ optional: false, config: file }),
    ).resolves.toMatchObject([
      { kind: 'runtime' },
      { preloads: ['./setup.ts'], config },
    ])
    expect(bun.JSONC.parse).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(config),
    )
  })

  it.each([
    ['./plugin.ts', ['plugin.ts']],
    [
      ['./plugin.ts', 'pkg'],
      ['plugin.ts', 'pkg'],
    ],
  ])(
    'finds the plugins %j of Bun.serve from the folder of the config, and keeps one that it does not find',
    async (plugins, found) => {
      await writeFile(
        path.join(directory, 'bunfig.toml'),
        JSON.stringify({ serve: { static: { env: 'PUBLIC_*', plugins } } }),
      )

      await expect(read()).resolves.toMatchObject([
        { kind: 'runtime' },
        {
          config: {
            serve: {
              static: {
                plugins: found.map(name =>
                  name === 'pkg' ? name : path.join(directory, name),
                ),
                env: 'PUBLIC_*',
              },
            },
          },
          preloads: [],
        },
      ])
    },
  )

  it.each(['ucs2', 'utf8'] as const)(
    'reads a config in %s that starts with a byte order mark',
    async encoding => {
      await writeFile(
        path.join(directory, 'bunfig.toml'),
        `${BYTE_ORDER_MARK}{ "smol": true }`,
        encoding,
      )

      await expect(read()).resolves.toMatchObject([
        { kind: 'runtime' },
        { config: { smol: true }, kind: 'config' },
      ])
    },
  )

  it('gives no settings for a config that may be missing, and for an empty one', async () => {
    let empty = { kind: 'config', preloads: [], config: {}, files: [] }

    await expect(read()).resolves.toMatchObject([{ kind: 'runtime' }, empty])

    await writeFile(path.join(directory, 'bunfig.toml'), 'null')

    await expect(read()).resolves.toMatchObject([
      { kind: 'runtime' },
      empty,
      { kind: 'runtime' },
      empty,
    ])
  })

  it('tells why it cannot read a config that has to be there, or parse one', async () => {
    await expect(read({ optional: false })).resolves.toMatchObject([
      { kind: 'runtime' },
      {
        message: expect.stringMatching(/^ENOENT: /u) as string,
        kind: 'failed',
      },
    ])

    await rm(path.join(directory, 'out.jsonl'))
    await writeFile(path.join(directory, 'bunfig.toml'), '')
    vi.mocked(bun.TOML.parse).mockImplementationOnce(() => {
      throw new SyntaxError('TOML Parse error')
    })

    await expect(read()).resolves.toMatchObject([
      { kind: 'runtime' },
      { message: 'TOML Parse error', kind: 'failed' },
    ])
  })
})
