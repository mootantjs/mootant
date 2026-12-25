import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunSessionStart } from '../../../adapters/bun/types/bun-session-start'

import { getChildPath } from '../../../adapters/bun/get-child-path'
import { prepareBun } from '../../../adapters/bun/prepare-bun'
import { askHelper } from '../../../adapters/bun/ask-helper'

vi.mock(import('../../../adapters/bun/ask-helper'), () => ({
  askHelper: vi.fn(),
}))

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('prepareBun', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-prepare-'))
  })

  afterEach(async () => {
    vi.mocked(askHelper).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it("writes the two configs, with mootant's preload first and a module of its own after each preload of the project", async () => {
    let setup = path.resolve('/p', 'setup.ts')
    vi.mocked(askHelper).mockResolvedValue({
      config: {
        config: { test: { preload: ['./setup.ts', 'pkg'], root: 'src' } },
        preloads: ['./setup.ts', 'pkg', 'bun:jsc'],
        files: [setup, null, 'bun:jsc'],
        kind: 'config',
      },
      runtime: {
        binary: '/opt/bun',
        version: '1.5.0',
        revision: 'abc',
        kind: 'runtime',
      },
    })
    let start: BunSessionStart = {
      context: {
        workDirectory: directory,
        concurrency: null,
        root: '/p',
        files: [],
      },
      groups: new Set(),
      directory,
      env: {},
    }
    let flags = {
      preloads: ['bun:jsc'],
      config: 'my.toml',
      before: [],
      after: [],
    }
    let runtime = await prepareBun(start, '/bin/bun', flags)

    expect(askHelper).toHaveBeenCalledExactlyOnceWith(start, '/bin/bun', flags)
    expect(runtime).toStrictEqual({
      unitConfig: path.join(directory, 'unit.json'),
      listConfig: path.join(directory, 'list.json'),
      preloads: ['./setup.ts', 'pkg', 'bun:jsc'],
      config: path.resolve('/p', 'my.toml'),
      binary: '/opt/bun',
      version: '1.5.0',
      revision: 'abc',
      setup: [setup],
      macros: false,
    })

    let last = [0, 1, 2].map(index => path.join(directory, `last-${index}.js`))

    expect(
      JSON.parse(await readFile(runtime.unitConfig, 'utf8')),
    ).toStrictEqual({
      test: {
        preload: [
          getChildPath('preload'),
          './setup.ts',
          last[0],
          'pkg',
          last[1],
          'bun:jsc',
          last[2],
        ],
        root: 'src',
      },
    })
    expect(
      JSON.parse(await readFile(runtime.listConfig, 'utf8')),
    ).toStrictEqual({ test: { preload: [getChildPath('list')], root: 'src' } })
    await expect(readFile(last[2]!, 'utf8')).resolves.toBe(
      "globalThis[Symbol.for('mootant.last-plugin')]?.()\n",
    )
  })

  it.each([
    [{ pkg: { value: './macro.ts' } }, true],
    [false, false],
    [undefined, false],
  ])(
    "tells whether the project's config names macros: %j",
    async (macros, named) => {
      vi.mocked(askHelper).mockResolvedValue({
        runtime: {
          binary: '/opt/bun',
          version: '1.5.0',
          revision: 'abc',
          kind: 'runtime',
        },
        config: {
          config: { macros },
          kind: 'config',
          preloads: [],
          files: [],
        },
      })
      let runtime = await prepareBun(
        {
          context: {
            workDirectory: directory,
            concurrency: null,
            root: '/p',
            files: [],
          },
          groups: new Set(),
          directory,
          env: {},
        },
        '/bin/bun',
        { preloads: [], config: null, before: [], after: [] },
      )

      expect(runtime.macros).toBe(named)
    },
  )
})
