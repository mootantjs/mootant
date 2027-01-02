import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire, Module } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { trackResolves } from '../../../adapters/shared/track-resolves'
import { hideOuterSlots } from '../../helpers/hide-outer-slots'

/**
 * Functions of Node's loader as it made them, which each test gets back.
 */
let find = Reflect.get(Module, '_resolveFilename') as unknown
let enter = Reflect.get(Module, '_load') as unknown
let load = Reflect.get(Module.prototype, 'load') as unknown

/**
 * Directory of the modules of the current test.
 */
let directory = ''

/**
 * Receiver of the paths of the current test.
 */
let read = vi.fn<(file: string) => void>()

/**
 * Files that the code of the current test wrote itself.
 */
let written = new Set<string>()

/**
 * What the tracking of inputs gives the search.
 */
let inputs = { owns: (file: string) => written.has(file), read }

/**
 * Lists what the receiver got, relative to the directory of the modules.
 *
 * @returns The paths in the order they came.
 */
function listReads(): string[] {
  return read.mock.calls.map(([file]) => path.relative(directory, file))
}

describe('trackResolves', () => {
  hideOuterSlots()

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-resolves-')),
    )
    await writeFile(path.join(directory, 'data.json'), '{}')
  })

  afterEach(async () => {
    Reflect.set(Module, '_resolveFilename', find)
    Reflect.set(Module, '_load', enter)
    Reflect.set(Module.prototype, 'load', load)
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.resolves'))
    read.mockReset()
    written.clear()
    await rm(directory, { recursive: true, force: true })
  })

  it('reports what the code only looks for, found or not, and gives it what Node does', () => {
    trackResolves(inputs)
    let local = createRequire(path.join(directory, 'a.cjs'))

    expect(local.resolve('./data')).toBe(path.join(directory, 'data.json'))
    expect(() => local.resolve('./sub/gone')).toThrow(
      expect.objectContaining({ code: 'MODULE_NOT_FOUND' }) as Error,
    )
    expect(local.resolve('node:fs')).toBe('node:fs')
    expect(listReads()).toStrictEqual([
      'data.json',
      'sub/gone',
      'sub/gone.js',
      'sub/gone.json',
      'sub/gone.node',
      'sub/gone/package.json',
    ])
  })

  it('goes on without its slot, which the tests of mootant take off in a run of mootant on itself', () => {
    trackResolves(inputs)
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.resolves'))
    let local = createRequire(path.join(directory, 'a.cjs'))

    expect(local.resolve('./data.json')).toBe(path.join(directory, 'data.json'))
    expect(listReads()).toStrictEqual(['data.json'])
  })

  it('starts from the directories that the code gives', () => {
    trackResolves(inputs)
    let local = createRequire(path.join(directory, 'sub/a.cjs'))

    expect(() => local.resolve('./gone', { paths: [directory] })).toThrow(
      expect.objectContaining({ code: 'MODULE_NOT_FOUND' }) as Error,
    )
    expect(listReads()).toStrictEqual([
      'gone',
      'gone.js',
      'gone.json',
      'gone.node',
      'gone/package.json',
    ])
  })

  it('reports the link or the manifest that leads a module to another file, as it loads too', async () => {
    trackResolves(inputs)
    await mkdir(path.join(directory, 'folder'))
    await writeFile(path.join(directory, 'folder/main.cjs'), 'exports.a = 1')
    await writeFile(
      path.join(directory, 'folder/package.json'),
      '{ "main": "main.cjs" }',
    )
    await symlink('data.json', path.join(directory, 'link.json'))
    let local = createRequire(path.join(directory, 'a.cjs'))

    expect(local('./folder')).toStrictEqual({ a: 1 })
    expect(local('./data.json')).toStrictEqual({})
    expect(listReads()).toStrictEqual(['folder/package.json'])

    read.mockClear()

    expect(local('./link.json')).toStrictEqual({})
    expect(listReads()).toStrictEqual([
      'link.json',
      'link.json.js',
      'link.json.json',
      'link.json.node',
      'link.json/package.json',
    ])
  })

  it('reports nothing beside a file that the code wrote itself, though a link leads to it', async () => {
    trackResolves(inputs)
    await symlink('.', path.join(directory, 'behind'))
    let file = path.join(directory, 'data.json')
    let local = createRequire(path.join(directory, 'a.cjs'))
    written.add(file)

    expect(local.resolve('./behind/data.json')).toBe(file)
    expect(local('./behind/data')).toStrictEqual({})
    expect(listReads()).toStrictEqual([])
  })

  it('keeps what Node gives for a list of directories that is none', () => {
    trackResolves(inputs)
    let local = createRequire(path.join(directory, 'sub/a.cjs'))

    /**
     * Looks for a file from what the code gives in place of a list of paths.
     *
     * @param paths - What the code gives.
     * @returns What Node finds.
     */
    function look(paths: unknown): string {
      return local.resolve('./data', { paths } as never)
    }

    expect(look([directory, undefined])).toBe(path.join(directory, 'data.json'))
    expect(() => look(directory)).toThrow(
      expect.objectContaining({ code: 'ERR_INVALID_ARG_VALUE' }) as Error,
    )
    expect(listReads()).toStrictEqual(['data.json'])
  })

  it('reports nothing for a name that no module gives', () => {
    trackResolves(inputs)
    let look = Reflect.get(Module, '_resolveFilename') as (
      name: string,
    ) => string

    expect(() => look('./gone')).toThrow(
      expect.objectContaining({ code: 'MODULE_NOT_FOUND' }) as Error,
    )
    expect(listReads()).toStrictEqual([])
  })

  it('leaves out what a module loads, but not what it looks for as it runs, with a loader that looks for more names too', async () => {
    trackResolves(inputs)
    let own = Reflect.get(Module, '_resolveFilename') as (
      this: unknown,
      name: string,
      ...rest: unknown[]
    ) => string
    Reflect.set(
      Module,
      '_resolveFilename',
      function (this: unknown, name: string, ...rest: unknown[]): string {
        try {
          return own.call(this, `${name}.ts`, ...rest)
        } catch {
          return own.call(this, name, ...rest)
        }
      },
    )
    await writeFile(path.join(directory, 'b.cjs'), 'module.exports = 2')
    await writeFile(
      path.join(directory, 'a.cjs'),
      `let first = require('./b.cjs')
let found = require.resolve('./data.json')
let second = require('./b.cjs')
module.exports = [first, second, found]`,
    )
    let local = createRequire(path.join(directory, 'test.cjs'))

    expect(local('./a.cjs')).toStrictEqual([
      2,
      2,
      path.join(directory, 'data.json'),
    ])
    expect(() => local('./gone.cjs') as unknown).toThrow(
      expect.objectContaining({ code: 'MODULE_NOT_FOUND' }) as Error,
    )
    expect(listReads()).toStrictEqual([
      'data.json.ts',
      'data.json.ts.js',
      'data.json.ts.json',
      'data.json.ts.node',
      'data.json.ts/package.json',
      'data.json',
    ])
  })

  it('wraps the loader once and reports to the last receiver', () => {
    let first = vi.fn<(file: string) => void>()
    trackResolves({ owns: () => false, read: first })
    let wrapped = Reflect.get(Module, '_load') as unknown
    trackResolves(inputs)
    createRequire(path.join(directory, 'a.cjs')).resolve('./data.json')

    expect(Reflect.get(Module, '_load')).toBe(wrapped)
    expect(first).not.toHaveBeenCalled()
    expect(listReads()).toStrictEqual(['data.json'])
  })
})
