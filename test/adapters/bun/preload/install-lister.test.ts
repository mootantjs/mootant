import type { PluginRegister, PluginBuilder } from 'bun'

import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { installLister } from '../../../../adapters/bun/preload/install-lister'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('installLister', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-lister-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('gives every module an empty text and writes the path of each main module', async () => {
    let resolves: Parameters<PluginBuilder['onResolve']>[] = []
    let loads: Parameters<PluginBuilder['onLoad']>[] = []
    let bun = createFakeBun({
      plugin: Object.assign(
        ({ setup }: Parameters<PluginRegister>[0]) => {
          setup({
            onResolve: (...resolve) => {
              resolves.push(resolve)
            },
            onLoad: (...load) => {
              loads.push(load)
            },
            module: () => {},
          })
        },
        { clearAll: () => {} },
      ),
      main: '/p/a.test.ts',
    })
    let out = path.join(directory, 'files.jsonl')
    installLister(bun, out)
    let [[names, resolve]] = resolves as [
      Parameters<PluginBuilder['onResolve']>,
    ]
    let [[texts, load]] = loads as [Parameters<PluginBuilder['onLoad']>]
    /**
     * Looks a module up, then loads it.
     *
     * @param file - Its path.
     * @returns What Bun is told.
     */
    function ask(file: string): unknown {
      let found = resolve({
        kind: 'import-statement',
        resolveDir: '/p',
        path: file,
      })
      return [found, load({ path: file })]
    }
    let first = ['/p/setup.ts', '/p/a.test.ts'].map(ask)
    bun.main = '/p/b:c.test.ts'
    let second = ['/p/a.test.ts', '/p/b:c.test.ts'].map(ask)

    expect([resolves, loads].map(hooks => hooks.length)).toStrictEqual([1, 1])
    expect(names).toStrictEqual({ filter: expect.any(RegExp) as RegExp })
    expect(names.filter.test('/p/any\nname')).toBe(true)
    expect(texts).toStrictEqual({ namespace: 'mootant', filter: names.filter })
    expect([...first, ...second]).toStrictEqual(
      ['setup.ts', 'a.test.ts', 'a.test.ts', 'b:c.test.ts'].map(name => [
        { namespace: 'mootant', path: `/p/${name}` },
        { loader: 'js', contents: '' },
      ]),
    )
    await expect(readFile(out, 'utf8')).resolves.toBe(
      '{"file":"/p/a.test.ts"}\n{"file":"/p/b:c.test.ts"}\n',
    )
  })
})
