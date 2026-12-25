/* Cspell:words mmap */

import type { BunApi } from 'bun'

import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { trackBunReads } from '../../../../adapters/bun/preload/track-bun-reads'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Temporary directory of the current test, where it runs.
 */
let directory = ''

/**
 * Object `Bun` of the current test.
 */
let bun: BunApi

/**
 * Modules of Bun and Node by name, as the code of the current test loads them.
 */
let modules: Record<string, object>

/**
 * Object that `expect` gives in the current test.
 */
let matchers: object

/**
 * What the code of the current test read, changed and wrote as a whole, how
 * often it did what cannot be told, and whether each path lies in a directory
 * that the code made under a name of its own.
 */
let temporary = vi.fn<(file: string) => boolean>(() => false)
let change = vi.fn<(file: string) => void>()
let write = vi.fn<(file: string) => void>()
let read = vi.fn<(file: string) => void>()
let tell = vi.fn<() => void>()

/**
 * Methods of a file of Bun, which give their names.
 */
const FILE_METHODS = [
  'arrayBuffer',
  'formData',
  'exists',
  'stream',
  'bytes',
  'image',
  'slice',
  'json',
  'stat',
  'text',
  'delete',
  'unlink',
  'write',
  'writer',
]

/**
 * Makes a class whose instances keep what they were made with.
 *
 * @returns A class of its own, since the tracking changes it.
 */
function createClass(): new (...given: unknown[]) => { given: unknown[] } {
  return class {
    public readonly given: unknown[]

    public constructor(...given: unknown[]) {
      this.given = given
    }

    public static open(...given: unknown[]): unknown[] {
      return given
    }
  }
}

/**
 * Calls a method of an object by its name.
 *
 * @param target - Object with the method.
 * @param name - Name of the method.
 * @param given - Arguments.
 * @returns What the method gives.
 */
function call(target: object, name: string, ...given: unknown[]): unknown {
  let method = Reflect.get(target, name) as (...given: unknown[]) => unknown
  return Reflect.apply(method, target, given)
}

/**
 * Makes an instance of a class by the name of the class.
 *
 * @param target - Object with the class.
 * @param name - Name of the class.
 * @param given - Arguments of the constructor.
 * @returns The instance.
 */
function make(target: object, name: string, ...given: unknown[]): object {
  let Class = Reflect.get(target, name) as new (...given: unknown[]) => object
  return new Class(...given)
}

/**
 * Starts the tracking for the current test.
 */
function track(): void {
  trackBunReads(
    { expect: () => Object.create(matchers) as object, load, bun },
    { temporary, change, write, read },
    tell,
  )
}

/**
 * Lists the files that a mock got, from the directory of the current test.
 *
 * @param mock - Receiver of the reads, the changes or the writes.
 * @returns Their paths in the order of the calls.
 */
function list(mock: typeof read): string[] {
  return mock.mock.calls.map(([file]) => path.relative(directory, file))
}

/**
 * Finds the object with the methods of a file of Bun.
 *
 * @returns The prototype of the files.
 */
function getFileMethods(): object {
  return Object.getPrototypeOf(bun.file('')) as object
}

/**
 * Gives a module by its name.
 *
 * @param name - Name of the module.
 * @returns What it exports.
 */
function load(name: string): unknown {
  return modules[name]
}

describe('trackBunReads', () => {
  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-reads-')),
    )
    vi.spyOn(process, 'cwd').mockReturnValue(directory)
    let methods = Object.fromEntries(
      FILE_METHODS.map(name => [name, vi.fn(() => name)]),
    )
    bun = Object.assign(
      createFakeBun({
        file: name => Object.assign(Object.create(methods) as never, { name }),
        main: path.join(directory, 'test/a.test.ts'),
      }),
      {
        FileSystemRouter: createClass(),
        write: vi.fn(() => 'write'),
        serve: vi.fn(() => 'serve'),
        build: vi.fn(() => 'build'),
        mmap: vi.fn(() => 'mmap'),
        Archive: createClass(),
        Image: createClass(),
      },
    )
    Object.assign(Reflect.get(bun, 'Archive') as object, {
      write: () => 'archived',
    })
    for (let [name, method] of [
      ['Archive', 'extract'],
      ['Image', 'write'],
    ] as const) {
      let { prototype } = Reflect.get(bun, name) as { prototype: object }
      Reflect.set(prototype, method, () => method)
    }
    let Database = createClass()
    let DatabaseSync = createClass()
    modules = {
      'bun:ffi': { dlopen: vi.fn(() => 'dlopen'), cc: vi.fn(() => 'cc') },
      'node:sqlite': { Database: DatabaseSync, DatabaseSync },
      'bun:sqlite': { default: Database, Database },
    }
    matchers = { toMatchFileSnapshot: vi.fn(() => 'matched') }
    vi.stubGlobal(
      'fetch',
      vi.fn(() => 'fetched'),
    )
    for (let mock of [temporary, read, change, write, tell]) {
      mock.mockReset()
    }
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await rm(directory, { recursive: true, force: true })
  })

  it.each(FILE_METHODS.slice(0, 10))(
    'takes in a file that its method %s reads, whether it is there or not',
    name => {
      track()
      let file = bun.file('missing.txt')

      expect(read).not.toHaveBeenCalled()
      expect(call(file, name)).toBe(name)
      expect(list(read)).toStrictEqual(['missing.txt'])
      expect(change).not.toHaveBeenCalled()
      expect(write).not.toHaveBeenCalled()
    },
  )

  it.each(FILE_METHODS.slice(10, 13))(
    'takes in a file that its method %s changes before the call, and as written once it succeeded',
    async name => {
      let finish: (value: string) => void = () => {}
      let done = new Promise(resolve => {
        finish = resolve
      })
      Reflect.set(getFileMethods(), name, () => done)
      track()
      let result = call(bun.file('new.txt'), name)
      await Promise.resolve()

      expect(list(change)).toStrictEqual(['new.txt'])
      expect(write).not.toHaveBeenCalled()

      finish(name)

      await expect(result).resolves.toBe(name)
      expect(list(write)).toStrictEqual(['new.txt'])
      expect(read).not.toHaveBeenCalled()
    },
  )

  it.each<[string, (file: string) => unknown]>([
    ['the method write of a file', file => call(bun.file(file), 'write', '')],
    ['Bun.write', file => call(bun, 'write', file, '')],
  ])(
    'takes a file that %s failed to write for changed only, and counts it once the code names it again',
    async (_what, run) => {
      for (let target of [getFileMethods(), bun]) {
        Reflect.set(target, 'write', () => Promise.reject(new Error('exists')))
      }
      await writeFile(path.join(directory, 'old.txt'), '')
      track()

      await expect(run('old.txt')).rejects.toThrow('exists')
      expect(list(change)).toStrictEqual(['old.txt'])
      expect(write).not.toHaveBeenCalled()
      expect(read).not.toHaveBeenCalled()

      bun.file('old.txt')
      await Promise.resolve()

      expect(list(read)).toStrictEqual(['old.txt'])
    },
  )

  it.each([
    [[], false],
    [['new.txt'], true],
  ])(
    'takes %j for written by a writer, which keeps the end of a file that is there, when its directory being new is %s',
    async (written, isTemporary) => {
      temporary.mockReturnValue(isTemporary)
      await writeFile(path.join(directory, 'old.txt'), '')
      track()
      for (let name of ['old.txt', 'new.txt']) {
        expect(call(bun.file(name), 'writer')).toBe('writer')
      }

      await Promise.resolve()

      expect(list(change)).toStrictEqual(['old.txt', 'new.txt'])
      expect(list(write)).toStrictEqual(written)
      expect(list(read)).toStrictEqual(['old.txt'])
    },
  )

  it('takes in a file that is there once Bun.file names it, since a response may read it on its own', async () => {
    await writeFile(path.join(directory, 'a.txt'), '')
    track()
    bun.file('a.txt')
    bun.file(0)
    bun.file('/dev/null')

    expect(read).not.toHaveBeenCalled()

    await Promise.resolve()

    expect(list(read)).toStrictEqual(['a.txt'])
  })

  it('leaves out a read of a file that is written as soon as it is named', async () => {
    await writeFile(path.join(directory, 'a.txt'), '')
    Reflect.set(bun, 'write', () => Promise.resolve(4))
    track()

    await expect(call(bun, 'write', bun.file('a.txt'), 'text')).resolves.toBe(4)
    expect(list(write)).toStrictEqual(['a.txt'])
    expect(read).not.toHaveBeenCalled()
  })

  it('takes in the folders that Bun makes for a file, too, as written only in a new directory', () => {
    track()
    call(bun, 'write', 'new/a/out.txt', 'text')
    call(bun.file('new/b.txt'), 'write', 'text')
    let files = ['new/a/out.txt', 'new/a', 'new', 'new/b.txt', 'new']

    expect(list(change)).toStrictEqual(files)
    expect(list(write)).toStrictEqual(['new/a/out.txt', 'new/b.txt'])

    write.mockClear()
    temporary.mockReturnValue(true)
    call(bun, 'write', 'new/a/out.txt', 'text')

    expect(list(write)).toStrictEqual(files.slice(0, 3))
  })

  it('stops at the root of a drive that is missing', async () => {
    vi.resetModules()
    vi.doMock(import('node:fs'), async importOriginal => {
      let { default: original } = await importOriginal()
      return { default: { ...original, existsSync: () => false } }
    })
    let fresh = await import('../../../../adapters/bun/preload/track-bun-reads')
    vi.doUnmock('node:fs')
    fresh.trackBunReads(
      { expect: () => matchers, load, bun },
      { temporary, change, write, read },
      tell,
    )
    call(bun, 'write', '/gone/a.txt', 'text')

    expect(change.mock.calls).toStrictEqual([['/gone/a.txt'], ['/gone'], ['/']])
  })

  it('leaves out what has no path, such as a descriptor or a blob in memory', () => {
    track()
    let file = bun.file(0)

    expect(call(file, 'text')).toBe('text')
    expect(call(file, 'writer')).toBe('writer')
    expect(read).not.toHaveBeenCalled()
    expect(change).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('takes in what the functions and classes of Bun read, change and write', () => {
    track()

    expect(call(bun, 'write', 'out.txt', 'text')).toBe('write')
    expect(call(bun, 'mmap', 'map.bin')).toBe('mmap')
    expect(call(bun, 'build', { outdir: 'dist' })).toBe('build')

    let image = make(bun, 'Image', 'a.png')

    expect(image).toMatchObject({ given: ['a.png'] })
    expect(call(image, 'write', 'b.png')).toBe('write')

    let archive = Reflect.get(bun, 'Archive') as object

    expect(call(archive, 'write', 'a.tar', {})).toBe('archived')
    expect(call(make(bun, 'Archive', 'a.tar'), 'extract', 'files')).toBe(
      'extract',
    )

    make(bun, 'Image', new Uint8Array([1, 2]))
    make(bun, 'Image', 'data:image/png;base64,AAAA')
    call(bun, 'write', 1, 'text')

    expect(list(change)).toStrictEqual([
      'out.txt',
      'map.bin',
      'dist',
      'b.png',
      'a.tar',
      'files',
    ])
    expect(list(write)).toStrictEqual(['out.txt', 'b.png', 'a.tar'])
    expect(list(read)).toStrictEqual(['map.bin', 'a.png'])
  })

  it('takes in the files that fetch gets, but no other address', () => {
    track()
    let { href } = pathToFileURL(path.join(directory, 'a b.json'))
    for (let target of [
      href,
      new URL(href),
      { url: href },
      'https://example.com/a.json',
      undefined,
    ]) {
      expect(call(globalThis, 'fetch', target)).toBe('fetched')
    }

    expect(list(read)).toStrictEqual(['a b.json', 'a b.json', 'a b.json'])
  })

  it.each<[string, unknown, string[]]>([
    ['docs/**/*.md', undefined, ['docs', 'docs/api']],
    ['**/*.md', 'docs', ['docs', 'docs/api']],
    ['**/*.md', { cwd: 'docs' }, ['docs', 'docs/api']],
    ['**/*.md', { cwd: 'docs', dot: true }, ['docs', 'docs/.old', 'docs/api']],
    ['docs/.*/*.md', undefined, ['docs', 'docs/.old', 'docs/api']],
    ['./docs/../docs/*/*', { cwd: null }, ['docs', 'docs/api']],
    ['docs/*', undefined, ['docs']],
    ['*.md', undefined, ['']],
    [
      'docs/**/*.md',
      { followSymlinks: true },
      ['docs', 'docs/api', 'docs/link'],
    ],
  ])(
    'takes in the folders that a scan for %s with %j walks',
    async (pattern, options, folders) => {
      await mkdir(path.join(directory, 'docs/.old'), { recursive: true })
      await mkdir(path.join(directory, 'docs/api'))
      await mkdir(path.join(directory, 'src'))
      await symlink(
        path.join(directory, 'src'),
        path.join(directory, 'docs/link'),
      )
      track()
      let glob = make(bun, 'Glob', pattern)

      expect(read).not.toHaveBeenCalled()
      expect(call(glob, 'scanSync', options)).toStrictEqual([options])
      expect(list(read).toSorted()).toStrictEqual(folders)

      read.mockClear()
      call(glob, 'scan', options)

      expect(list(read).toSorted()).toStrictEqual(folders)
    },
  )

  it('takes in every folder for a scan of a glob that was made before the tracking', async () => {
    await mkdir(path.join(directory, 'docs'))
    let glob = make(bun, 'Glob', 'docs/*')
    track()
    call(glob, 'scanSync')

    expect(list(read)).toStrictEqual(['', 'docs'])
  })

  it('takes in the folders of a router, those of links too, but none that is hidden', async () => {
    await mkdir(path.join(directory, 'pages/blog'), { recursive: true })
    await mkdir(path.join(directory, 'pages/.old'))
    await mkdir(path.join(directory, 'src'))
    await symlink(
      path.join(directory, 'src'),
      path.join(directory, 'pages/link'),
    )
    track()
    make(bun, 'FileSystemRouter', { style: 'nextjs', dir: 'pages' })

    expect(list(read).toSorted()).toStrictEqual([
      'pages',
      'pages/blog',
      'pages/link',
    ])
  })

  it.each<[string, () => unknown]>([
    ['Database', () => make(modules['bun:sqlite']!, 'Database', 'a.db')],
    [
      'the default export',
      () => make(modules['bun:sqlite']!, 'default', 'a.db'),
    ],
    [
      'Database.open',
      () =>
        call(
          Reflect.get(modules['bun:sqlite']!, 'Database') as object,
          'open',
          'a.db',
        ),
    ],
    [
      'DatabaseSync',
      () => make(modules['node:sqlite']!, 'DatabaseSync', 'a.db'),
    ],
    [
      'the other name of DatabaseSync',
      () => make(modules['node:sqlite']!, 'Database', 'a.db'),
    ],
  ])(
    'takes in the files of a database that %s opens, missing ones too, but in a new directory these as made by the code',
    async (_what, open) => {
      let files = ['a.db', 'a.db-wal', 'a.db-journal']
      await writeFile(path.join(directory, 'a.db'), '')
      await writeFile(path.join(directory, 'a.db-wal'), '')
      track()
      open()

      expect(list(read)).toStrictEqual(files)
      expect(list(change)).toStrictEqual(files)
      expect(write).not.toHaveBeenCalled()

      read.mockClear()
      temporary.mockReturnValue(true)
      open()

      expect(list(read)).toStrictEqual(files.slice(0, 2))
      expect(list(write)).toStrictEqual(files.slice(2))
    },
  )

  it('takes none of the missing files of a database that does not open for made by the code', () => {
    temporary.mockReturnValue(true)
    modules['bun:sqlite'] = {
      Database: class {
        public constructor() {
          throw new Error('unable to open database file')
        }
      },
    }
    track()

    expect(() =>
      make(modules['bun:sqlite']!, 'Database', 'missing/a.db'),
    ).toThrow('unable to open')
    expect(list(change)[0]).toBe('missing/a.db')
    expect(write).not.toHaveBeenCalled()
  })

  it.each<[unknown, string[]]>([
    [' a.db ', ['a.db']],
    ['file:a.db', ['a.db']],
    ['file:a.db?mode=ro', ['a.db']],
    ['file:a%20b.db#x', ['a b.db']],
    [new URL('file:///data/a.db'), ['/data/a.db']],
    ['file:///data/a.db', ['/data/a.db']],
    [':memory:', []],
    ['', []],
    [undefined, []],
    [new Uint8Array([1]), []],
  ])('finds the file of the database %s', (name, files) => {
    track()
    make(modules['bun:sqlite']!, 'Database', name)

    expect(read.mock.calls.map(([file]) => file)).toStrictEqual(
      files.flatMap(file =>
        ['', '-wal', '-journal'].map(suffix =>
          path.resolve(directory, file + suffix),
        ),
      ),
    )
  })

  it('takes in the file of a file snapshot, which stands beside the test file', () => {
    track()

    expect(call(matchers, 'toMatchFileSnapshot', '__shots__/a.txt')).toBe(
      'matched',
    )
    expect(list(read)).toStrictEqual(['test/__shots__/a.txt'])
  })

  it('tells once that the code read what cannot be told', () => {
    track()

    expect(tell).not.toHaveBeenCalled()
    expect(call(bun, 'build')).toBe('build')
    expect(call(modules['bun:ffi']!, 'dlopen')).toBe('dlopen')
    expect(call(modules['bun:ffi']!, 'cc')).toBe('cc')
    expect(tell).toHaveBeenCalledExactlyOnceWith()
  })

  it.each(['dlopen', 'cc'])('tells it for the first %s, too', name => {
    track()
    call(modules['bun:ffi']!, name)

    expect(tell).toHaveBeenCalledExactlyOnceWith()
  })

  it.each([
    [{ routes: { '/static/*': { dir: './public' } } }, 1],
    [{ static: { '/*': { dir: '.' } } }, 1],
    [{ routes: { '/*': { GET: { dir: '.' } } } }, 1],
    [{ routes: { '/a': { GET: () => {} }, '/': null } }, 0],
    [{ fetch: () => {} }, 0],
    [undefined, 0],
  ])('tells it for a server with a folder: %j', (options, times) => {
    track()

    expect(call(bun, 'serve', options)).toBe('serve')
    expect(tell).toHaveBeenCalledTimes(times)
  })

  it('never throws where the code gives what Bun does not take', () => {
    track()

    expect(make(bun, 'FileSystemRouter')).toMatchObject({ given: [] })
    expect(call(globalThis, 'fetch', null)).toBe('fetched')
    expect(read).not.toHaveBeenCalled()
  })

  it('gets by with a Bun that lacks some of the functions and classes', () => {
    bun = createFakeBun()
    modules = {
      'bun:sqlite': { Database: class {} },
      'node:sqlite': {},
      'bun:ffi': {},
    }
    matchers = {}

    expect(track).not.toThrow()
    expect(Reflect.has(bun, 'Archive')).toBe(false)
    expect(Reflect.has(bun, 'Image')).toBe(false)
    expect(Reflect.has(bun, 'mmap')).toBe(false)
  })
})
