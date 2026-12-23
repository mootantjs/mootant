import type * as FilePromises from 'node:fs/promises'
import type * as FileSystem from 'node:fs'

import {
  beforeEach,
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  writeFile,
  realpath,
  symlink,
  mkdtemp,
  mkdir,
  rm,
} from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { UNKNOWN_HASH } from '../../../core/cache/unknown-hash'
import { hashFiles } from '../../../core/cache/hash-files'

vi.mock(import('node:fs/promises'), async importOriginal => ({
  ...(await importOriginal()),
  readdir: vi.fn(),
}))

vi.mock(import('node:fs'), async importOriginal => ({
  ...(await importOriginal()),
  readFile: vi.fn() as never,
  createReadStream: vi.fn(),
  stat: vi.fn() as never,
}))

let { createReadStream, readFile, stat } = await import('node:fs')
let { readdir } = await import('node:fs/promises')
let actual = await vi.importActual<typeof FilePromises>('node:fs/promises')
let actualSystem = await vi.importActual<typeof FileSystem>('node:fs')

/**
 * Directory with the files of the tests.
 */
let directory = ''

/**
 * Makes every path look like a file of a size.
 *
 * @param size - Size in bytes.
 */
function setSize(size: number): void {
  vi.mocked(stat).mockImplementation(((
    _file: string,
    done: (error: null, stats: unknown) => void,
  ) => {
    done(null, { isDirectory: () => false, isFile: () => true, size })
  }) as never)
}

describe('hashFiles', () => {
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-hash-'))
    await Promise.all(
      Array.from({ length: 40 }, (_value, index) =>
        writeFile(path.join(directory, `${index}.ts`), String(index % 2)),
      ),
    )
  })

  beforeEach(() => {
    vi.mocked(createReadStream).mockReset()
    vi.mocked(createReadStream).mockImplementation(
      actualSystem.createReadStream,
    )
    vi.mocked(readFile).mockReset()
    vi.mocked(readFile).mockImplementation(actualSystem.readFile)
    vi.mocked(readdir).mockReset()
    vi.mocked(readdir).mockImplementation(actual.readdir)
    vi.mocked(stat).mockReset()
    vi.mocked(stat).mockImplementation(actualSystem.stat)
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('hashes each file once, equal contents equally', async () => {
    let first = path.join(directory, '0.ts')
    let hashes = await hashFiles(
      [
        first,
        first,
        path.join(directory, '1.ts'),
        path.join(directory, '2.ts'),
      ],
      directory,
    )

    expect(readFile).toHaveBeenCalledTimes(3)
    expect(createReadStream).not.toHaveBeenCalled()
    expect(hashes.size).toBe(3)
    expect(hashes.get(first)).toMatch(/^[\da-f]{64}$/u)
    expect(hashes.get(path.join(directory, '2.ts'))).toBe(hashes.get(first))
    expect(hashes.get(path.join(directory, '1.ts'))).not.toBe(hashes.get(first))
  })

  it('hashes the bytes of a file, also of an empty one and of one that is not UTF-8 text', async () => {
    let file = path.join(directory, 'edited.txt')
    let contents = [[], [0xfe], [0xff]].map(bytes => Buffer.from(bytes))
    await writeFile(file, contents[0]!)
    let empty = (await hashFiles([file], directory)).get(file)
    await writeFile(file, contents[1]!)
    let before = (await hashFiles([file], directory)).get(file)
    await writeFile(file, contents[2]!)
    let edited = (await hashFiles([file], directory)).get(file)
    await rm(file)

    expect([empty, before, edited]).toStrictEqual(
      contents.map(content =>
        createHash('sha256').update(content).digest('hex'),
      ),
    )
  })

  it('gives null for files that cannot be read', async () => {
    let locked = path.join(directory, '0.ts')
    vi.mocked(readdir).mockRejectedValueOnce(new Error('EACCES'))
    vi.mocked(readFile).mockImplementationOnce(((
      _file: string,
      done: (error: Error) => void,
    ) => {
      done(new Error('EACCES'))
    }) as never)
    let hashes = await hashFiles(
      [path.join(directory, 'missing.ts'), directory, locked],
      directory,
    )

    expect([...hashes.values()]).toStrictEqual([null, null, null])
  })

  it('reads a large file as a stream, with the hash of a whole read', async () => {
    let file = path.join(directory, 'chunks.txt')
    await writeFile(file, 'one two three')
    let whole = (await hashFiles([file], directory)).get(file)
    setSize(16 * 1024 * 1024 + 1)
    let streamed = (await hashFiles([file], directory)).get(file)
    vi.mocked(createReadStream).mockImplementation(
      () =>
        Readable.from(
          ['one ', 'two ', 'three'].map(text => Buffer.from(text)),
        ) as never,
    )
    let chunked = (await hashFiles([file], directory)).get(file)
    vi.mocked(createReadStream).mockImplementation(
      () => Readable.from([Buffer.from('one two four')]) as never,
    )
    let other = (await hashFiles([file], directory)).get(file)
    await rm(file)

    expect(whole).toMatch(/^[\da-f]{64}$/u)
    expect([streamed, chunked]).toStrictEqual([whole, whole])
    expect(other).not.toBe(whole)
    expect(createReadStream).toHaveBeenCalledTimes(3)
  })

  it('reads neither a pipe nor a device, which may never end, and tells their content apart from a missing file', async () => {
    let pipe = path.join(directory, 'pipe')
    /* Cspell:disable-next-line */
    execFileSync('mkfifo', [pipe])
    let hashes = await hashFiles([pipe, '/dev/null'], directory)

    expect(Object.fromEntries(hashes)).toStrictEqual({
      '/dev/null': UNKNOWN_HASH,
      [pipe]: UNKNOWN_HASH,
    })
    expect(readFile).not.toHaveBeenCalled()
    expect(createReadStream).not.toHaveBeenCalled()
    expect(readdir).not.toHaveBeenCalled()
  })

  it('hashes a directory by the names in it', async () => {
    let folder = path.join(directory, 'folder')
    await mkdir(folder)
    await writeFile(path.join(folder, 'b.json'), '')
    await writeFile(path.join(folder, 'a.json'), '')
    let before = (await hashFiles([folder], directory)).get(folder)
    await writeFile(path.join(folder, 'a.json'), 'changed')
    let edited = (await hashFiles([folder], directory)).get(folder)
    await writeFile(path.join(folder, 'c.json'), '')
    let added = (await hashFiles([folder], directory)).get(folder)
    await mkdir(path.join(folder, 'd'))
    let nested = (await hashFiles([folder], directory)).get(folder)
    await writeFile(path.join(folder, 'd/e.json'), '')
    let inner = (await hashFiles([folder], directory)).get(folder)
    await rm(path.join(folder, 'd'), { recursive: true })
    await writeFile(path.join(folder, 'd'), '')
    let replaced = (await hashFiles([folder], directory)).get(folder)
    await rm(folder, { recursive: true })

    expect(before).toMatch(/^[\da-f]{64}$/u)
    expect(edited).toBe(before)
    expect(added).not.toBe(before)
    expect(nested).not.toBe(added)
    expect(inner).toBe(nested)
    expect(replaced).not.toBe(nested)
  })

  it.each([
    ['.mootant', 'mootant writes its reports there after a run'],
    ['node_modules', 'mootant makes it for its cache in a root that has none'],
  ])('leaves %s out of the names of the root, as %s', async (name, _reason) => {
    let folder = path.join(directory, 'project')
    await mkdir(folder)
    await writeFile(path.join(folder, 'a.json'), '')
    let before = (await hashFiles([folder], folder)).get(folder)
    await mkdir(path.join(folder, name))
    let after = (await hashFiles([folder], folder)).get(folder)
    await rm(folder, { recursive: true })

    expect(before).toMatch(/^[\da-f]{64}$/u)
    expect(after).toBe(before)
  })

  it('leaves them out of the names of the root read by its real path, when the run gives the root by a link', async () => {
    let folder = path.join(directory, 'project')
    let link = path.join(directory, 'link')
    await mkdir(folder)
    await writeFile(path.join(folder, 'a.json'), '')
    await symlink(folder, link)
    let real = await realpath(folder)
    let before = (await hashFiles([real], link)).get(real)
    await mkdir(path.join(folder, 'node_modules'))
    await mkdir(path.join(folder, '.mootant'))
    let after = (await hashFiles([real], link)).get(real)
    await rm(link)
    await rm(folder, { recursive: true })

    expect(before).toMatch(/^[\da-f]{64}$/u)
    expect(after).toBe(before)
  })

  it.each(['.mootant', 'node_modules'])(
    'keeps %s in the names of any other directory, as a folder or a file',
    async name => {
      let folder = path.join(directory, 'data')
      await mkdir(folder)
      await writeFile(path.join(folder, 'a.json'), '')
      let before = (await hashFiles([folder], directory)).get(folder)
      await mkdir(path.join(folder, name))
      let withFolder = (await hashFiles([folder], directory)).get(folder)
      await rm(path.join(folder, name), { recursive: true })
      await writeFile(path.join(folder, name), '')
      let withFile = (await hashFiles([folder], directory)).get(folder)
      await rm(folder, { recursive: true })

      expect(before).toMatch(/^[\da-f]{64}$/u)
      expect(withFolder).not.toBe(before)
      expect(withFile).not.toBe(before)
      expect(withFile).not.toBe(withFolder)
    },
  )

  it('reads at most 32 files at once', async () => {
    setSize(0)
    let reading = 0
    let most = 0
    vi.mocked(readFile).mockImplementation(((
      _file: string,
      done: (error: null, content: Buffer) => void,
    ) => {
      reading += 1
      most = Math.max(most, reading)
      setTimeout(() => {
        reading -= 1
        done(null, Buffer.from(''))
      }, 1)
    }) as never)
    let hashes = await hashFiles(
      Array.from({ length: 40 }, (_value, index) =>
        path.join(directory, `${index}.ts`),
      ),
      directory,
    )

    expect(hashes.size).toBe(40)
    expect(most).toBe(32)
  })
})
