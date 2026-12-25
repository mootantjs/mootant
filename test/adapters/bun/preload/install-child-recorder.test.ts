import type { PluginRegister, ResolveRequest, PluginBuilder, BunApi } from 'bun'

import { writeFile, readFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { installChildRecorder } from '../../../../adapters/bun/preload/install-child-recorder'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Hooks that the recorder of the current test registered.
 */
let loads: Parameters<PluginBuilder['onLoad']>[] = []

/**
 * Hooks for the names of modules that the recorder of the current test
 * registered.
 */
let resolves: Parameters<PluginBuilder['onResolve']>[] = []

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Installs the recorder of a unit whose switch plan has `/p/a.ts` and
 * `/p/b.ts`.
 *
 * @param fields - What differs from the fake `Bun`.
 */
function install(fields: Partial<BunApi> = {}): void {
  installChildRecorder(
    createFakeBun({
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
      ...fields,
    }),
    JSON.stringify({
      plan: path.join(directory, 'plan.json'),
      out: path.join(directory, 'out.jsonl'),
    }),
  )
}

/**
 * Reads what the recorder of the current test told of the modules.
 *
 * @returns Files of its records, in their order.
 */
async function readFiles(): Promise<unknown[]> {
  let text = await readFile(path.join(directory, 'out.jsonl'), 'utf8')
  return text
    .trim()
    .split('\n')
    .slice(1)
    .map(line => (JSON.parse(line) as { file: string }).file)
}

describe('installChildRecorder', () => {
  beforeEach(async () => {
    loads = []
    resolves = []
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-child-'))
    await writeFile(
      path.join(directory, 'plan.json'),
      '{"/p/a.ts":"/w/0.json","/p/b.ts":"/w/1.json"}',
    )
    await writeFile(path.join(directory, 'out.jsonl'), '{"kind":"start"}\n')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('adds a record for each switched file that loads, once, and leaves every module as it is', async () => {
    install()
    let [[constraints, load]] = loads as [Parameters<PluginBuilder['onLoad']>]
    let answers = [
      '/p/b.ts?fresh=1',
      '/p/main.ts',
      '/p/b.ts',
      '/p/a.ts?raw',
      '/p/a.ts',
    ].map(id => load({ path: id }))

    expect(loads).toHaveLength(1)
    expect(constraints.filter.test('/p/any\nname')).toBe(true)
    expect(answers).toStrictEqual(answers.map(() => undefined))
    await expect(
      readFile(path.join(directory, 'out.jsonl'), 'utf8'),
    ).resolves.toBe(
      '{"kind":"start"}\n{"kind":"child","file":"/p/b.ts"}\n{"kind":"child","file":"/p/a.ts"}\n',
    )
  })

  it('counts a module that Bun loads without asking for its text as something names it', async () => {
    install()
    let [[constraints, resolve]] = resolves as [
      Parameters<PluginBuilder['onResolve']>,
    ]
    let requests: Partial<ResolveRequest>[] = [
      { path: './a.ts?fresh=1' },
      { path: './main.ts?fresh=0.5' },
      { path: 'missing?fresh=0.5' },
      { path: './b.ts?raw&v=0.5' },
      { path: './a.ts?fresh=0.5' },
    ]
    let answers = requests.map(request =>
      resolve({
        kind: 'import-statement',
        resolveDir: '/p',
        path: '',
        ...request,
      }),
    )

    expect(resolves).toHaveLength(1)
    expect(constraints.filter.test('./any\nname')).toBe(true)
    expect(answers).toStrictEqual(answers.map(() => undefined))
    await expect(readFiles()).resolves.toStrictEqual(['/p/a.ts'])
  })

  it('counts a module in a folder with a colon, and the main one, which comes from no folder', async () => {
    await writeFile(
      path.join(directory, 'plan.json'),
      '{"/p/a:b/a.ts":"/w/0.json","/p/a:b/b.ts":"/w/1.json"}',
    )
    install()
    let [[, resolve]] = resolves as [Parameters<PluginBuilder['onResolve']>]
    resolve({ kind: 'import-statement', path: '/p/a:b/b.ts' })
    resolve({ kind: 'require-call', resolveDir: '/p/a:b', path: './a.ts' })

    await expect(readFiles()).resolves.toStrictEqual([
      '/p/a:b/b.ts',
      '/p/a:b/a.ts',
    ])
  })

  it('takes no question of its own for one of the code', async () => {
    let asked = 0
    install({
      resolveSync: (name, from) => {
        asked += 1
        let [[, resolve]] = resolves as [Parameters<PluginBuilder['onResolve']>]
        resolve({ kind: 'import-statement', resolveDir: from, path: name })
        return path.resolve(from, name)
      },
    })
    let [[, resolve]] = resolves as [Parameters<PluginBuilder['onResolve']>]
    resolve({ kind: 'import-statement', resolveDir: '/p/a:b', path: '../a.ts' })

    expect(asked).toBe(1)
    await expect(readFiles()).resolves.toStrictEqual(['/p/a.ts'])
  })

  it('makes no out file for a unit that has ended', async () => {
    await rm(path.join(directory, 'out.jsonl'))
    install()

    expect(loads).toStrictEqual([])
    await expect(readdir(directory)).resolves.toStrictEqual(['plan.json'])
  })

  it('does nothing once the plan is gone with the session', async () => {
    await rm(path.join(directory, 'plan.json'))
    install()

    expect(loads).toStrictEqual([])
  })
})
