import type {
  PluginRegister,
  ResolveRequest,
  PluginBuilder,
  ModuleText,
  BunApi,
} from 'bun'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

import type { BunRecord } from '../../../../adapters/bun/types/bun-record'
import type { BunSwitch } from '../../../../adapters/bun/types/bun-switch'
import type { BunUnit } from '../../../../adapters/bun/types/bun-unit'

import { installBunSwitch } from '../../../../adapters/bun/preload/install-bun-switch'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Hook of a plugin that finds modules, with the ids it takes.
 */
type ResolveHook = Parameters<PluginBuilder['onResolve']>

/**
 * Hook of a plugin that gives texts, with the ids it takes.
 */
type LoadHook = Parameters<PluginBuilder['onLoad']>

/**
 * Functions of `node:fs` that the switch of a project with preloads replaces.
 */
let original = {
  readFilePromise: fs.promises.readFile,
  readFileSync: fs.readFileSync,
  readFile: fs.readFile,
}

/**
 * What Bun adds to a name as it looks for a file, nothing first.
 */
const ENDINGS = [
  '',
  '.tsx',
  '.cjs',
  '.jsx',
  '.mjs',
  '.cts',
  '.mts',
  '.js',
  '.ts',
  '.json',
  '.node',
]

/**
 * Byte order mark as it appears at the start of a text read as UTF-8.
 */
let mark = String.fromCodePoint(0xfe_ff)

/**
 * Temporary directory of the current test, with its modules and its plan.
 */
let directory = ''

/**
 * Hooks of the plugins of the process, in the order of their registration, and
 * the modules they gave by id.
 */
let hooks: {
  modules: Map<string, () => ModuleText>
  resolve: ResolveHook[]
  load: LoadHook[]
} = createHooks()

/**
 * Object `Bun` of the current test.
 */
let bun: BunApi

/**
 * Records of the current test, with those of the loaded modules.
 */
let records: BunRecord[] = []

/**
 * Paths from the directory of the current test that decided what a name
 * resolves to.
 */
let reads: string[] = []

/**
 * Installs the switch of a unit whose plan has every module of `texts` with the
 * text `switched <name>` in place of its text.
 *
 * @param texts - Texts of the switched modules by the names of their files.
 * @param unit - Fields that differ from those of a unit that switches every
 *   file of a project without preloads.
 * @returns What the switch knows of the modules.
 */
async function install(
  texts: Record<string, string>,
  unit: Partial<Pick<BunUnit, 'plugins' | 'only'>> = {},
): Promise<BunSwitch> {
  let entries: Record<string, string> = {}
  for (let [name, text] of Object.entries(texts)) {
    // eslint-disable-next-line no-await-in-loop -- The files are few.
    let file = await writeModule(name, text)
    // eslint-disable-next-line no-await-in-loop -- The files are few.
    entries[file] = await writeModule(
      `${name}.json`,
      JSON.stringify({ switched: `switched ${name}`, original: text, file }),
    )
  }
  let plan = await writeModule('plan.json', JSON.stringify(entries))
  return installBunSwitch(
    bun,
    { plugins: false, only: null, plan, ...unit },
    {
      read: file => {
        reads.push(path.relative(directory, file))
      },
      load: file => {
        records.push({ kind: 'load', file })
      },
      write: record => {
        records.push(record)
      },
      owns: file => path.basename(file).startsWith('written'),
    },
  )
}

/**
 * Has Bun find files that exist, by a name with its extension, asking the
 * plugins about each name first.
 *
 * @returns Names and folders that were looked up.
 */
function findFiles(): [string, string][] {
  let names: [string, string][] = []
  bun.resolveSync = (name, from) => {
    names.push([name, path.relative(directory, from)])
    resolve(name, 'dynamic-import')
    let file = path.resolve(from, name)
    if (!fs.existsSync(file)) {
      throw new Error(`Cannot find module '${name}' from '${from}'`)
    }
    return file
  }
  return names
}

/**
 * Registers a plugin of the project that compiles every module it reads as text
 * through `node:fs`.
 *
 * @param filter - Ids that the plugin takes.
 * @param compile - Compiles a text, or gives null to pass the module on.
 */
function addProjectPlugin(
  filter: RegExp,
  compile: (code: string) => string | null,
): void {
  bun.plugin({
    setup: build => {
      build.onLoad({ filter }, ({ path: file }) => {
        let contents = compile(fs.readFileSync(file, 'utf8'))
        return contents === null ? undefined : { loader: 'js', contents }
      })
    },
    name: 'project',
  })
}

/**
 * Asks the plugins which module a name stands for, as Bun does.
 *
 * @param name - The name, looked up from the directory of the test.
 * @param kind - What asks for it.
 * @returns Id of the module, or undefined when Bun has to find it itself.
 */
function resolve(
  name: string,
  kind: ResolveRequest['kind'] = 'import-statement',
): undefined | string {
  for (let [{ filter }, answer] of hooks.resolve) {
    let found =
      filter.test(name) ?
        answer({ resolveDir: directory, path: name, kind })
      : undefined
    if (found !== undefined) {
      return found.path
    }
  }
  return undefined
}

/**
 * Asks the plugins for the text of a module, as Bun does.
 *
 * @param id - Id of the module.
 * @returns The first answer, or undefined when Bun has to load it itself.
 */
function load(id: string): ModuleText | undefined {
  for (let [{ filter }, answer] of hooks.load) {
    let text = filter.test(id) ? answer({ path: id }) : undefined
    if (text !== undefined) {
      return text
    }
  }
  return undefined
}

/**
 * Writes a module of the current test.
 *
 * @param name - Name of its file.
 * @param text - Text on the disk.
 * @returns Absolute path of the file.
 */
async function writeModule(name: string, text: string): Promise<string> {
  let file = path.join(directory, name)
  await writeFile(file, text)
  return file
}

/**
 * Reports a file as served, as its switched text does at its end.
 *
 * @param file - Absolute path of the file.
 */
function serve(file: string): void {
  let served = Reflect.get(globalThis, Symbol.for('mootant.served')) as (
    name: string,
  ) => void
  served(file)
}

/**
 * Does what the module after a preload of the project does.
 */
function endPreload(): void {
  let register = Reflect.get(
    globalThis,
    Symbol.for('mootant.last-plugin'),
  ) as () => void
  register()
}

/**
 * Gives the end of a switched text.
 *
 * @param file - Absolute path of the file.
 * @returns Line that reports the file as served.
 */
function getServedCall(file: string): string {
  return `\n;globalThis[Symbol.for("mootant.served")]?.(${JSON.stringify(file)})`
}

/**
 * Lists the files that decide what Bun finds under a name.
 *
 * @param name - What an import names.
 * @returns The paths, the one without an ending first and the manifest of the
 *   folder last.
 */
function addEndings(name: string): string[] {
  return [...ENDINGS, '/package.json'].map(ending => `${name}${ending}`)
}

/**
 * Makes the hooks of a process without plugins.
 *
 * @returns No hooks.
 */
function createHooks(): typeof hooks {
  return { modules: new Map(), resolve: [], load: [] }
}

describe('installBunSwitch', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-switch-'))
    hooks = createHooks()
    records = []
    reads = []
    bun = createFakeBun({
      plugin: Object.assign(
        ({ setup }: Parameters<PluginRegister>[0]) => {
          setup({
            module: (id, give) => {
              hooks.modules.set(id, give)
            },
            onResolve: (...hook) => {
              hooks.resolve.push(hook)
            },
            onLoad: (...hook) => {
              hooks.load.push(hook)
            },
          })
        },
        {
          clearAll: () => {
            hooks = createHooks()
          },
        },
      ),
    })
  })

  afterEach(async () => {
    fs.promises.readFile = original.readFilePromise
    fs.readFileSync = original.readFileSync
    fs.readFile = original.readFile
    syncBuiltinESMExports()
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.last-plugin'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    await rm(directory, { recursive: true, force: true })
  })

  it.each([
    ['a.ts', 'ts'],
    ['a.mts', 'ts'],
    ['a.cts', 'ts'],
    ['a.tsx', 'tsx'],
    ['a.js', 'jsx'],
    ['a.mjs', 'jsx'],
    ['a.cjs', 'jsx'],
    ['a.jsx', 'jsx'],
  ])(
    'gives the switched text of %s in the language %s',
    async (name, loader) => {
      let modules = await install({ [name]: 'disk' })
      let file = path.join(directory, name)
      let answer = load(file)

      expect(answer).toStrictEqual({
        contents: `switched ${name}${getServedCall(file)}`,
        loader,
      })
      expect(records).toStrictEqual([{ kind: 'load', file }])

      serve(file)

      expect(modules.listPast([file])).toStrictEqual([])
    },
  )

  it('reports each file once as its switched text ran', async () => {
    await install({ 'a.ts': 'disk' })
    let file = path.join(directory, 'a.ts')
    serve(file)
    serve(file)

    expect(records).toStrictEqual([{ kind: 'served', file }])
  })

  it('leaves other modules to Bun and tells each once', async () => {
    let modules = await install({ 'a.ts': 'disk' })
    let id = '/p/node_modules/b/index.js?fresh=1'

    expect([load(id), load(id), load('/p/c.ts')]).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(records).toStrictEqual([
      { kind: 'load', file: id },
      { file: '/p/c.ts', kind: 'load' },
    ])
    expect(modules.asked).toStrictEqual(new Set(['/p/c.ts', id]))
  })

  it('switches a module that loads with a query as one of its own', async () => {
    await install({ 'a.ts': 'disk' })
    let file = path.join(directory, 'a.ts')

    expect([
      load(`${file}?fresh=1`)?.loader,
      load(`${file}?fresh=2`)?.contents,
      load(`${file}?raw`),
    ]).toStrictEqual(['ts', `switched a.ts${getServedCall(file)}`, undefined])
    expect(records).toStrictEqual([
      { kind: 'load', file },
      { kind: 'load', file },
      { file: `${file}?raw`, kind: 'load' },
    ])
  })

  it('switches only the file of the mutant', async () => {
    let modules = await install(
      { 'a.ts': 'disk', 'b.ts': 'disk' },
      { only: path.join(directory, 'b.ts') },
    )

    expect(load(path.join(directory, 'a.ts'))).toBeUndefined()
    expect(load(path.join(directory, 'b.ts'))?.loader).toBe('ts')
    expect(modules.planned(path.join(directory, 'a.ts'))).toBe(false)
    expect(modules.planned(path.join(directory, 'b.ts'))).toBe(true)
    expect(modules.listPast([])).toStrictEqual([])
  })

  it('drops the byte order mark', async () => {
    await install({ 'a.ts': `${mark}disk` })
    await writeModule(
      'a.ts.json',
      JSON.stringify({
        file: path.join(directory, 'a.ts'),
        switched: `${mark}switched`,
        original: `${mark}disk`,
      }),
    )
    let file = path.join(directory, 'a.ts')

    expect(load(file)?.contents).toBe(`switched${getServedCall(file)}`)
  })

  it('leaves a file whose text changed to Bun', async () => {
    let modules = await install({ 'a.ts': 'disk' })
    let file = await writeModule('a.ts', 'edited')

    expect(load(file)).toBeUndefined()
    expect(records).toStrictEqual([
      { kind: 'load', file },
      { kind: 'mismatched', file },
    ])
    expect(modules.listPast([file])).toStrictEqual([file])
  })

  it('leaves a CommonJS module of bun build to Bun', async () => {
    let modules = await install({
      'a.js': '// @bun @bun-cjs\n(function(exports) {})',
    })
    let file = path.join(directory, 'a.js')

    expect(load(file)).toBeUndefined()
    expect(modules.listPast([file])).toStrictEqual([file])
  })

  it('gives Bun a module about which it asks no hook, under the same id', async () => {
    let names = findFiles()
    let modules = await install({ 'a.ts': 'disk' })
    await writeModule('b.ts', 'other')
    let file = path.join(directory, 'a.ts')
    let id = `${file}?fresh=0.5`
    let timed = `${file}?at=10:35.000`
    let other = `${path.join(directory, 'b.ts')}?fresh=0.5`

    expect(
      [
        './a.ts?fresh=0.5',
        './a.ts?fresh=0.5',
        './b.ts?fresh=0.5',
        './b.ts?fresh=0.5',
        './a.ts?at=10:35.000',
        './a.ts?fresh=1',
        './a.ts?version=1.2.x',
        './a.ts',
      ].map(name => resolve(name)),
    ).toStrictEqual(Array.from({ length: 8 }, () => undefined))
    expect(names).toStrictEqual([
      ['./a.ts', ''],
      ['./a.ts', ''],
      ['./b.ts', ''],
      ['./b.ts', ''],
      ['./a.ts', ''],
    ])
    expect([...hooks.modules.keys()]).toStrictEqual([id, timed])
    expect(hooks.modules.get(id)!()).toStrictEqual({
      contents: `switched a.ts${getServedCall(file)}`,
      loader: 'ts',
    })
    /**
     * Bun asks nothing more about either.
     */
    expect(records).toStrictEqual([
      { kind: 'load', file },
      { kind: 'load', file: other },
      { kind: 'load', file },
    ])
    expect(modules.asked).toStrictEqual(new Set([other, timed, id]))
    expect(reads).toStrictEqual([])
  })

  it('leaves a CommonJS module that a statement names under such an id to Bun, which would run it before those that stand first', async () => {
    Object.assign(bun.Transpiler.prototype as object, {
      scan: () => ({ exports: [], imports: [] }),
    })
    findFiles()
    let modules = await install({ 'a.cjs': 'disk' })
    let file = path.join(directory, 'a.cjs')
    let named = `${file}?fresh=0.5`
    resolve('./a.cjs?fresh=0.5')
    resolve('./a.cjs?fresh=0.5')
    resolve('./a.cjs?fresh=0.5', 'dynamic-import')
    serve(file)

    expect(hooks.modules).toStrictEqual(new Map())
    expect(modules.asked).toStrictEqual(new Set())
    expect(modules.listPast([named])).toStrictEqual([file])

    bun.plugin.clearAll()
    resolve('./a.cjs?fresh=0.5', 'dynamic-import')
    resolve('./a.cjs?fresh=0.6', 'dynamic-import')
    resolve('./a.cjs?fresh=0.7', 'require-call')

    expect([...hooks.modules.keys()]).toStrictEqual([
      `${file}?fresh=0.6`,
      `${file}?fresh=0.7`,
    ])
  })

  it('gives Bun the modules whose path has a colon, and reports the test file, which comes from no folder', async () => {
    findFiles()
    let folder = path.join(directory, 'x:y')
    await mkdir(folder)
    await install({ 'x:y/a.ts': 'disk', 'b:c.ts': 'disk' })
    let test = await writeModule('d:e.test.ts', '')
    let data = await writeModule('x:y/f.json', '{}')
    for (let request of [
      { resolveDir: directory, path: './b:c.ts' },
      { resolveDir: folder, path: './f.json' },
      { resolveDir: folder, path: './a.ts' },
      { path: test },
    ]) {
      for (let [, answer] of hooks.resolve) {
        answer({ ...request, kind: 'import-statement' })
      }
    }
    let files = ['b:c.ts', 'x:y/a.ts'].map(name => path.join(directory, name))

    expect([...hooks.modules.keys()]).toStrictEqual(files)
    expect(records).toStrictEqual(
      [files[0], data, files[1], test].map(file => ({ kind: 'load', file })),
    )
    expect(reads).toStrictEqual([])
  })

  it.each<[string, Partial<ResolveRequest>]>([
    ['an alias with a colon', { path: 'app:a' }],
    ['a module in a folder with a colon', { resolveDir: '/p/x:y' }],
  ])('leaves the hook of the text a file that %s names', async (_, request) => {
    bun.resolveSync = () => path.join(directory, 'a.ts')
    let modules = await install({ 'a.ts': 'disk' })
    for (let [, answer] of hooks.resolve) {
      answer({
        kind: 'import-statement',
        resolveDir: directory,
        path: './a.ts',
        ...request,
      })
    }

    expect(hooks.modules.size).toBe(0)
    expect(modules.asked).toStrictEqual(new Set())
    expect(records).toStrictEqual([])
  })

  it('leaves such a module to Bun when its query asks for something else than the code', async () => {
    findFiles()
    await install({ 'a.ts': 'disk' })
    resolve('./a.ts?raw&v=0.5')

    expect(hooks.modules.size).toBe(0)
    expect(records).toStrictEqual([
      { file: `${path.join(directory, 'a.ts')}?raw&v=0.5`, kind: 'load' },
    ])
  })

  it('leaves such a module to Bun when the text of its file changed', async () => {
    findFiles()
    let modules = await install({ 'a.ts': 'disk' })
    let file = await writeModule('a.ts', 'edited')
    resolve('./a.ts?fresh=0.5')

    expect(hooks.modules.size).toBe(0)
    expect(records).toStrictEqual([
      { kind: 'mismatched', file },
      { kind: 'load', file },
    ])
    expect(modules.listPast([`${file}?fresh=0.5`])).toStrictEqual([file])
  })

  it.each<[ResolveRequest['kind'], string, string[]]>([
    ['require-resolve', './a.ts', ['a.ts']],
    ['dynamic-import', './b.json?fresh=1', ['b.json']],
    ['require-resolve', './gone/c', addEndings('gone/c')],
    ['dynamic-import', '/missing/c.ts', addEndings('/missing/c.ts')],
    [
      'dynamic-import',
      '../c.mjs',
      [...new Set([...addEndings('../c.mjs'), ...addEndings('../c')])],
    ],
    ['require-resolve', 'package', []],
    ['import-statement', './a.ts', []],
    ['require-call', './gone', []],
  ])('reports what the %s of %s depends on', async (kind, name, places) => {
    findFiles()
    await install({ 'a.ts': 'disk' })
    await writeModule('b.json', '{}')
    resolve(name, kind)

    expect(reads).toStrictEqual(
      places.map(place =>
        path.relative(directory, path.resolve(directory, place)),
      ),
    )
  })

  it.each<[ResolveRequest['kind'], string]>([
    ['dynamic-import', 'import.mjs'],
    ['require-resolve', 'require.cjs'],
  ])(
    'reports for %s the file that a package gives it',
    async (kind, expected) => {
      bun.resolveSync = (_name, from, esm = true) =>
        path.join(from, esm ? 'import.mjs' : 'require.cjs')
      await install({ 'a.ts': 'disk' })
      resolve('package', kind)

      expect(reads[0]).toBe(expected)
      expect(
        new Set(reads.slice(1).map(file => path.basename(file))),
      ).toStrictEqual(new Set(['package.json']))
    },
  )

  it.each<ResolveRequest['kind']>(['dynamic-import', 'require-resolve'])(
    'reports nothing for the %s of a file that the code wrote itself behind a link',
    async kind => {
      bun.resolveSync = () => path.join(directory, 'real/written.ts')
      await install({ 'a.ts': 'disk' })
      resolve(path.join(directory, 'link/written'), kind)

      expect(reads).toStrictEqual([])
    },
  )

  it('finds modules and registers plugins when a test replaces what it uses', async () => {
    findFiles()
    await install({ 'a.ts': 'disk' })
    let { plugin } = bun
    bun.resolveSync = () => '/p/other.ts'
    bun.plugin = Object.assign(() => {}, { clearAll: () => {} })
    resolve('./a.ts?fresh=0.5')
    plugin.clearAll()

    expect(hooks.modules.size).toBe(0)

    resolve('./a.ts?fresh=0.5')

    expect([...hooks.modules.keys()]).toStrictEqual([
      `${path.join(directory, 'a.ts')}?fresh=0.5`,
    ])
  })

  it('leaves an import that names nothing to Bun', async () => {
    await install({ 'a.ts': 'disk' })

    expect(resolve('nowhere?fresh=0.5')).toBeUndefined()
  })

  it('lets a plugin of the project compile the switched text', async () => {
    let modules = await install({ 'a.ts': 'disk' }, { plugins: true })
    let file = path.join(directory, 'a.ts')
    let compile = vi
      .fn<(code: string) => string>()
      .mockImplementation(code => `compiled ${code}`)
    addProjectPlugin(/\.ts$/u, compile)
    endPreload()

    expect(load(file)).toStrictEqual({
      contents: `compiled switched a.ts${getServedCall(file)}`,
      loader: 'js',
    })

    serve(file)

    expect(modules.listPast([file])).toStrictEqual([])
  })

  it('lists a file that one plugin only looked at before another read its bytes', async () => {
    let modules = await install({ 'a.ts': 'disk' }, { plugins: true })
    addProjectPlugin(/\.ts$/u, () => null)
    bun.plugin({
      setup: build => {
        build.onLoad({ filter: /\.ts$/u }, ({ path: file }) => ({
          contents: fs.readFileSync(file).toString(),
          loader: 'ts',
        }))
      },
      name: 'bytes',
    })
    endPreload()
    let file = path.join(directory, 'a.ts')

    expect(load(file)?.contents).toBe('disk')
    expect(modules.listPast([file])).toStrictEqual([file])
  })

  it('gives every read of a file its switched text until the modules that a plugin compiles ran', async () => {
    await install({ 'a.ts': 'disk' }, { plugins: true })
    endPreload()
    let file = path.join(directory, 'a.ts')
    let texts: string[] = []

    expect(fs.readFileSync(file, 'utf8')).toBe('disk')

    addProjectPlugin(/\.ts/u, code => {
      texts.push(
        code.slice(0, 'switched'.length),
        fs.readFileSync(file, 'utf8').slice(0, 8),
      )
      return code
    })
    endPreload()
    load(file)
    load(file)
    hooks.load[0]![1]({ path: `${file}?copy=2` })

    expect(texts).toStrictEqual(texts.map(() => 'switched'))

    serve(file)

    expect(fs.readFileSync(file, 'utf8')).toMatch(/^switched/u)

    serve(file)
    serve(file)

    expect(fs.readFileSync(file, 'utf8')).toBe('disk')

    hooks.load[0]![1]({ path: file })

    expect(fs.readFileSync(file, 'utf8')).toMatch(/^switched/u)
  })

  it('gives the text on the disk to a file that no plugin took and that reads itself', async () => {
    await install({ 'a.ts': 'disk' }, { plugins: true })
    endPreload()
    let file = path.join(directory, 'a.ts')

    expect(load(file)?.contents).toMatch(/^switched/u)
    expect(fs.readFileSync(file, 'utf8')).toBe('disk')
  })

  it('answers itself until the first preload of the project ran', async () => {
    await install({ 'a.ts': 'disk' }, { plugins: true })
    addProjectPlugin(/\.ts$/u, code => `compiled ${code}`)

    expect(load(path.join(directory, 'a.ts'))?.loader).toBe('ts')
  })

  it('gives the text of a file that no plugin took', async () => {
    await install({ 'a.ts': 'disk', 'b.ts': 'disk' }, { plugins: true })
    addProjectPlugin(/\/b\.ts$/u, () => null)
    endPreload()
    let other = load('/p/c.ts')

    expect(load(path.join(directory, 'a.ts'))?.loader).toBe('ts')
    expect(load(path.join(directory, 'b.ts'))?.loader).toBe('ts')
    expect(other).toBeUndefined()
  })

  it('gives the plugins of a later preload their turn first', async () => {
    await install({ 'a.ts': 'disk' }, { plugins: true })
    addProjectPlugin(/\.ts$/u, () => null)
    endPreload()
    addProjectPlugin(/\.ts$/u, code => `compiled ${code}`)
    endPreload()
    let file = path.join(directory, 'a.ts')

    expect(load(file)?.contents).toBe(
      `compiled switched a.ts${getServedCall(file)}`,
    )
  })

  it.each(['a.svelte', 'a.vue'])(
    'counts the component %s as served when a plugin read its text, also under a namespace of the plugin',
    async name => {
      let modules = await install({ [name]: '<p>' }, { plugins: true })
      addProjectPlugin(/\.(?:svelte|vue)$/u, code => `compiled ${code}`)
      endPreload()
      let file = path.join(directory, name)

      expect(load(file)?.contents).toBe(`compiled switched ${name}`)
      expect(records).toStrictEqual([
        { kind: 'load', file },
        { kind: 'served', file },
      ])
      expect(modules.listPast([file, `own:${file}`])).toStrictEqual([])
    },
  )

  it('leaves out a component whose plugin gives its parts without a read', async () => {
    let modules = await install({ 'a.vue': '<p>' }, { plugins: true })
    let read = vi
      .fn<(code: string) => string>()
      .mockImplementation(code => `compiled ${code}`)
    addProjectPlugin(/\.vue$/u, read)
    bun.plugin({
      setup: build => {
        build.onLoad({ filter: /\.vue\?type=script/u }, () => ({
          contents: 'part',
          loader: 'js',
        }))
      },
      name: 'parts',
    })
    endPreload()
    let file = path.join(directory, 'a.vue')
    load(file)

    expect(load(`${file}?type=script`)?.contents).toBe('part')
    expect(modules.listPast([file, `${file}?type=script`])).toStrictEqual([])
  })

  it('gives a plugin the text on the disk of a file that changed', async () => {
    let modules = await install({ 'a.svelte': '<p>' }, { plugins: true })
    addProjectPlugin(/\.svelte$/u, code => `compiled ${code}`)
    endPreload()
    let file = await writeModule('a.svelte', '<b>')

    expect(load(file)?.contents).toBe('compiled <b>')
    expect(records.at(-1)).toStrictEqual({ kind: 'mismatched', file })
    expect(modules.listPast([file])).toStrictEqual([file])
  })

  it('lists a component that no plugin loads, once it ran', async () => {
    let modules = await install({ 'a.vue': '<p>' })
    let file = path.join(directory, 'a.vue')

    expect(load(file)).toBeUndefined()
    expect(modules.listPast([])).toStrictEqual([])
    expect(modules.listPast([file])).toStrictEqual([file])
  })

  it('comes back after a test took the plugins away', async () => {
    await install({ 'a.ts': 'disk' })
    bun.plugin.clearAll()

    expect(hooks.load).toHaveLength(1)
    expect(load(path.join(directory, 'a.ts'))?.loader).toBe('ts')
  })

  it('gives the modules that Bun did not take yet anew after that, but not the others, which stay loaded', async () => {
    findFiles()
    await install({ 'a.ts': 'disk' })
    let ids = ['0.5', '1.5'].map(
      value => `${path.join(directory, 'a.ts')}?fresh=${value}`,
    )
    resolve('./a.ts?fresh=0.5')
    resolve('./a.ts?fresh=1.5')
    hooks.modules.get(ids[0]!)!()
    bun.plugin.clearAll()
    resolve('./a.ts?fresh=0.5')
    resolve('./a.ts?fresh=1.5')

    expect([...hooks.modules.keys()]).toStrictEqual([ids[1]])
  })

  it('comes back as the first and the last plugin of a project with preloads', async () => {
    await install({ 'a.ts': 'disk' }, { plugins: true })
    endPreload()
    bun.plugin.clearAll()

    expect(hooks.load).toHaveLength(2)
    expect(load(path.join(directory, 'a.ts'))?.loader).toBe('ts')
  })
})
