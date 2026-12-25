import type { BunApi } from 'bun'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

import { switchPluginReads } from '../../../../adapters/bun/preload/switch-plugin-reads'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Functions of `node:fs` that the switch replaces, as Node made them.
 */
let original = {
  readFilePromise: fs.promises.readFile,
  readFileSync: fs.readFileSync,
  readFile: fs.readFile,
}

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * File that a plugin compiles.
 */
let file = ''

/**
 * Object `Bun` of the current test, whose files hold `disk`.
 */
let bun: BunApi

/**
 * Calls of the function that gives the switched text.
 */
let getText = vi.fn<(file: string, code: string) => string>()

/**
 * Reads a file with a callback.
 *
 * @param parameters - Arguments of `fs.readFile` before the callback.
 * @returns What the callback got.
 */
function readWithCallback(...parameters: unknown[]): Promise<unknown[]> {
  return new Promise(resolve => {
    Reflect.apply(fs.readFile, fs, [
      ...parameters,
      (...results: unknown[]) => {
        resolve(results)
      },
    ])
  })
}

describe('switchPluginReads', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-reads-'))
    file = path.join(directory, 'a.svelte')
    await writeFile(file, 'disk')
    await writeFile(path.join(directory, 'b.svelte'), 'other')
    getText.mockReset()
    getText.mockImplementation((_file, code) => `switched ${code}`)
    let blob = {
      text(this: unknown): Promise<string> {
        return Promise.resolve(this === undefined ? 'unbound' : 'disk')
      },
    }
    bun = Object.defineProperty(createFakeBun(), 'file', {
      value: vi
        .fn<BunApi['file']>()
        .mockImplementation(() => Object.create(blob) as typeof blob),
      configurable: false,
      enumerable: true,
      writable: true,
    })
    switchPluginReads(bun, name => name === file, getText)
  })

  afterEach(async () => {
    fs.promises.readFile = original.readFilePromise
    fs.readFileSync = original.readFileSync
    fs.readFile = original.readFile
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true })
  })

  it('gives the switched text of a file that a plugin compiles', async () => {
    let texts = [
      readFileSync(file, 'utf8'),
      fs.readFileSync(file, { encoding: 'utf8' }),
      await readFile(file, 'utf8'),
      await fs.promises.readFile(file, 'utf8'),
      await promisify(fs.readFile)(file, 'utf8'),
      await bun.file(file).text(),
    ]

    expect(texts).toStrictEqual(texts.map(() => 'switched disk'))
    await expect(readWithCallback(file, 'utf8')).resolves.toStrictEqual([
      null,
      'switched disk',
    ])
    expect(getText).toHaveBeenCalledTimes(7)
    expect(getText).toHaveBeenLastCalledWith(file, 'disk')
  })

  it('gives the bytes on the disk, and the text there to a read by another name', async () => {
    let bytes = [
      readFileSync(file),
      await readFile(file),
      ...(await readWithCallback(file)).slice(1),
    ]

    expect(readFileSync(pathToFileURL(file), 'utf8')).toBe('disk')
    expect(bytes).toStrictEqual(bytes.map(() => Buffer.from('disk')))
    expect(getText).not.toHaveBeenCalled()
  })

  it.each([
    ['utf8', 'utf8'],
    ['the same name with a dash', ['utf', '8'].join('-')],
    ['the same name in capital letters', 'utf8'.toUpperCase()],
  ])('gives the switched text to a read as %s', async (_what, name) => {
    let encoding = name as 'utf8'

    expect(readFileSync(file, encoding)).toBe('switched disk')
    expect(readFileSync(file, { encoding })).toBe('switched disk')
    await expect(readFile(file, encoding)).resolves.toBe('switched disk')
    await expect(readWithCallback(file, { encoding })).resolves.toStrictEqual([
      null,
      'switched disk',
    ])
  })

  it.each(['latin1', 'binary', 'base64', 'hex'] as const)(
    'gives what is on the disk to a read as %s, from which a plugin makes a key',
    async encoding => {
      let key = Buffer.from('disk').toString(encoding)

      expect(readFileSync(file, encoding)).toBe(key)
      expect(readFileSync(file, { encoding })).toBe(key)
      await expect(readFile(file, { encoding })).resolves.toBe(key)
      await expect(readWithCallback(file, encoding)).resolves.toStrictEqual([
        null,
        key,
      ])
      expect(getText).not.toHaveBeenCalled()
    },
  )

  it('leaves the reads of other files alone', async () => {
    let other = path.join(directory, 'b.svelte')
    let opened = bun.file(other)

    expect(readFileSync(other, 'utf8')).toBe('other')
    await expect(readFile(other, 'utf8')).resolves.toBe('other')
    await expect(readWithCallback(other, 'utf8')).resolves.toStrictEqual([
      null,
      'other',
    ])
    expect(Object.keys(opened)).toStrictEqual([])
    await expect(opened.text()).resolves.toBe('disk')
  })

  it('gives the errors of a read', async () => {
    let missing = path.join(directory, 'missing')

    expect(() => readFileSync(missing)).toThrow(/ENOENT/u)
    await expect(readFile(missing)).rejects.toThrow(/ENOENT/u)
    await expect(readWithCallback(missing, 'utf8')).resolves.toMatchObject([
      { code: 'ENOENT' },
      undefined,
    ])
    expect(() => {
      Reflect.apply(fs.readFile, fs, [file])
    }).toThrow(/type function/u)
  })

  it('keeps how the methods are defined', () => {
    let { configurable, enumerable, writable } =
      Object.getOwnPropertyDescriptor(bun, 'file')!

    expect({ configurable, enumerable, writable }).toStrictEqual({
      configurable: false,
      enumerable: true,
      writable: true,
    })
    expect(Object.keys(fs)).toContain('readFileSync')
  })
})
