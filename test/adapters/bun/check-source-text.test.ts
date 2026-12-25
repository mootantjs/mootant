import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { readFileSync, readSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'

import type { SourceMarks } from '../../../adapters/bun/types/source-marks'

import { checkSourceText } from '../../../adapters/bun/check-source-text'

vi.mock(import('node:fs'), { spy: true })

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Checks a module with a text.
 *
 * @param text - What the module holds.
 * @param name - Name of the module.
 * @returns What it hides.
 */
async function check(text: string, name = 'a.ts'): Promise<SourceMarks> {
  let file = path.join(directory, name)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, text)
  return checkSourceText(file, new Map())
}

describe('checkSourceText', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-text-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each<[string, Partial<SourceMarks>]>([
    ['Bun.env.MODE', { variables: true, bun: true }],
    ['Bun["env"]', { variables: true, bun: true }],
    ['let { env } = Bun', { variables: true, bun: true }],
    ['import { env } from "bun"', { variables: true, bun: true }],
    ["import { env as own } from 'bun'", { variables: true, bun: true }],
    ['globalThis.Bun?.env', { variables: true, bun: true }],
    ['Bun.sql`select 1`', { variables: true, bun: true }],
    ['new Bun.SQL("")', { variables: true, bun: true }],
    ['import { redis } from "bun"', { variables: true, bun: true }],
    ['import { RedisClient } from "bun"', { variables: true, bun: true }],
    ['await Bun.s3.file("a").text()', { variables: true, bun: true }],
    ['import { S3Client } from "bun"', { variables: true, bun: true }],
    ['import { postgres } from "bun"', { variables: true, bun: true }],
    ['let env = {}; let sql = ""', { variables: true }],
    ['import { test } from "bun:test"; let env = {}', { variables: true }],
    ['Bunny.env', { variables: true }],
    ['export let runtime = Bun', { bun: true }],
    ['Bun.file("a.txt").text()', { bun: true }],
    ['Bun.version; process.env.MODE', { bun: true }],
    ['Bun.version; process?.env', { bun: true }],
    ['Bun.version; process . env', { bun: true }],
    ['Bun.version; import.meta.env.MODE', { bun: true }],
    ['Bun.version; environment', { bun: true }],
    ['process.env.MODE', {}],
    ["import.meta /* a */ .glob('./*.ts')", { files: true }],
  ])('finds what may hide an input in %s', async (text, marks) => {
    await expect(check(text)).resolves.toStrictEqual({
      variables: false,
      files: false,
      bun: false,
      ...marks,
    })
  })

  it('counts a page as one that hides what it loads', async () => {
    await expect(check('<p>', 'a.html')).resolves.toStrictEqual({
      variables: false,
      files: true,
      bun: false,
    })
  })

  it.each([
    'a.cjs',
    'a.mts',
    'a.jsx',
    'a.tsx',
    'a.js',
    'a.vue',
    'a.svelte',
    'a.custom',
    '.bin/run',
    'run',
    'a.json',
    'a.jsonc',
    'a.toml',
    'a.txt',
    'a.yaml',
    'a.css',
    'a.wasm',
  ])(
    'reads the code in %s, whatever Bun takes it for by itself',
    async name => {
      await expect(
        check('export let level: unknown = Bun.env.LEVEL', name),
      ).resolves.toStrictEqual({
        variables: true,
        files: false,
        bun: true,
      })
    },
  )

  it('reads code with elements in a file for data', async () => {
    await expect(
      check('export let level = <p>{Bun.env.LEVEL}</p>', 'a.txt'),
    ).resolves.toStrictEqual({ variables: true, files: false, bun: true })
  })

  it.each([
    ['a.json', '{ "keywords": ["bun"], "env": "macro", "type": "macro" }'],
    ['a.json', '["bun", { "url": "s3.amazonaws.com", "kind": "macro" }]'],
    ['a.css', '/* Bun */ a { margin: env(safe-area-inset-top) }'],
    ['a.txt', 'Bun reads it with import.meta.glob or from Bun.env.'],
    ['a.toml', '# Bun\n[env]\nredis = "a"'],
  ])('finds nothing in the data of %s', async (name, text) => {
    await expect(check(text, name)).resolves.toStrictEqual({
      variables: false,
      files: false,
      bun: false,
    })
  })

  it.each(['a.png', 'a.node'])(
    'finds nothing in the bytes of %s',
    async name => {
      await expect(check('\0 Bun.env', name)).resolves.toStrictEqual({
        variables: false,
        files: false,
        bun: false,
      })
    },
  )

  it('looks in a source that has a zero byte in a text', async () => {
    await expect(check("read('\0', Bun.env)", 'a.js')).resolves.toStrictEqual({
      variables: true,
      files: false,
      bun: true,
    })
  })

  it('reads no more than the start of a file that holds bytes, and nothing of a device', async () => {
    await writeFile(path.join(directory, 'a.node'), '\0'.repeat(20_000))
    let read = vi.mocked(readFileSync)
    let readHead = vi.mocked(readSync)
    read.mockClear()
    readHead.mockClear()
    let marks = [path.join(directory, 'a.node'), devNull].map(file =>
      checkSourceText(file, new Map()),
    )

    expect(read).not.toHaveBeenCalled()
    expect(readHead).toHaveReturnedTimes(1)
    expect(readHead).toHaveReturnedWith(8000)
    expect(marks).toStrictEqual([
      { variables: false, files: false, bun: false },
      { variables: false, files: false, bun: false },
    ])
  })

  it('finds nothing in a module that is no file', () => {
    expect(checkSourceText('/missing/a.ts', new Map())).toStrictEqual({
      variables: false,
      files: false,
      bun: false,
    })
  })

  it('reads each module once', async () => {
    let known = new Map<string, SourceMarks>()
    let file = path.join(directory, 'a.ts')
    await writeFile(file, 'Bun.env')
    let first = checkSourceText(file, known)
    await writeFile(file, '')

    expect(checkSourceText(file, known)).toBe(first)
    expect(known.get(file)).toBe(first)
  })
})
