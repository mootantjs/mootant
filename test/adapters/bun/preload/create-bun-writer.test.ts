import { writeFile, readFile, mkdtemp, stat, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

import type { BunWriter } from '../../../../adapters/bun/types/bun-writer'

import { createBunWriter } from '../../../../adapters/bun/preload/create-bun-writer'

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Out file of the current test.
 */
let out = ''

/**
 * Writer under test, made in each test.
 */
let writer: BunWriter

describe('createBunWriter', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-writer-'))
    out = path.join(directory, 'out.jsonl')
    await writeFile(out, '')
    writer = createBunWriter(out)
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true })
  })

  it('writes the records that may wait together with the next one that does not', async () => {
    writer.defer({ file: '/p/a.ts', kind: 'load' })
    writer.defer({ file: '/p/b.ts', kind: 'load' })
    let before = await readFile(out, 'utf8')
    writer.write({ kind: 'bail', seq: 1 })
    writer.write({ kind: 'bail', seq: 2 })

    expect(before).toBe('')
    await expect(readFile(out, 'utf8')).resolves.toBe(
      '{"file":"/p/a.ts","kind":"load"}\n{"file":"/p/b.ts","kind":"load"}\n{"kind":"bail","seq":1}\n{"kind":"bail","seq":2}\n',
    )
  })

  it('writes the records that wait at once when there are many', async () => {
    let file = `/p/${'a'.repeat(1000)}.ts`
    for (let count = 0; count < 20; count += 1) {
      writer.defer({ kind: 'load', file })
    }
    let text = await readFile(out, 'utf8')

    expect(text.split('\n')).toHaveLength(17)
  })

  it('tells the time of the file system under fake timers', async () => {
    writer.defer({ file: '/p/a.ts', kind: 'load' })
    vi.useFakeTimers({ now: 0 })
    let time = writer.now()
    vi.useRealTimers()
    let { mtimeMs } = await stat(out)

    expect(time).toBe(mtimeMs)
    expect(Math.abs(time - Date.now())).toBeLessThan(60_000)
    await expect(readFile(out, 'utf8')).resolves.toBe(
      '{"file":"/p/a.ts","kind":"load"}\n\n',
    )
  })

  it('goes on when a test replaces what it uses', async () => {
    vi.spyOn(fs, 'writeSync').mockReturnValue(0)
    vi.spyOn(fs, 'fstatSync').mockReturnValue({ mtimeMs: 1 } as never)
    syncBuiltinESMExports()
    let stringify = vi.spyOn(JSON, 'stringify').mockReturnValue('replaced')
    writer.write({ kind: 'bail', seq: 1 })
    let time = writer.now()
    stringify.mockRestore()

    expect(time).toBeGreaterThan(1)
    await expect(readFile(out, 'utf8')).resolves.toBe(
      '{"kind":"bail","seq":1}\n\n',
    )
  })
})
