import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createRecordWriter } from '../../../../adapters/shared/preload/create-record-writer'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('createRecordWriter', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(directory, { recursive: true, force: true })
  })

  it('appends one JSON line per record to the out file', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-records-'))
    let file = path.join(directory, 'out.jsonl')
    let write = createRecordWriter(file)
    let other = createRecordWriter(file)
    write({ kind: 'loaded' })
    other({ kind: 'close', seq: 1 })
    write({ file: '/a.js', kind: 'load' })
    let lines = (await readFile(file, 'utf8')).split('\n')

    expect(
      lines.map(line => (line === '' ? null : (JSON.parse(line) as unknown))),
    ).toStrictEqual([
      { kind: 'loaded' },
      { kind: 'close', seq: 1 },
      { file: '/a.js', kind: 'load' },
      null,
    ])
  })

  it('writes the record after a test replaced JSON.stringify', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-records-'))
    let file = path.join(directory, 'out.jsonl')
    let write = createRecordWriter(file)
    let replaced = vi.spyOn(JSON, 'stringify').mockReturnValue('replaced')
    write({ kind: 'loaded' })
    replaced.mockRestore()

    await expect(readFile(file, 'utf8')).resolves.toBe('{"kind":"loaded"}\n')
  })
})
