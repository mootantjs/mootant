import fs, {
  createWriteStream,
  createReadStream,
  writeFileSync,
  readFileSync,
  symlinkSync,
  mkdtempSync,
  renameSync,
  unlinkSync,
  existsSync,
  mkdirSync,
  rmdirSync,
  closeSync,
  linkSync,
  openSync,
  statSync,
  cpSync,
  rmSync,
} from 'node:fs'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { syncBuiltinESMExports } from 'node:module'
import url, { pathToFileURL } from 'node:url'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'

import { trackFileReads } from '../../../adapters/shared/track-file-reads'
import { hideOuterSlots } from '../../helpers/hide-outer-slots'

/**
 * Whether mootant runs these tests to check itself. It would note the 160,000
 * files of the largest copy for every mutant, which takes longer than the run.
 */
const CHECKS_ITSELF = Reflect.has(globalThis, '__mootant')

/**
 * Directory with the files of the tests.
 */
let directory = ''

/**
 * Starts recording into fresh lists.
 *
 * @param isTemporary - Whether each path lies in a directory that the code made
 *   under a name of its own.
 * @returns Paths read, changed and written, and directories made under names of
 *   their own.
 */
function record(
  isTemporary = false,
): Record<'changed' | 'created' | 'written' | 'read', string[]> {
  let paths = {
    changed: [] as string[],
    created: [] as string[],
    written: [] as string[],
    read: [] as string[],
  }
  trackFileReads({
    create: folder => {
      paths.created.push(path.relative(directory, folder))
    },
    change: file => {
      paths.changed.push(path.relative(directory, file))
    },
    write: file => {
      paths.written.push(path.relative(directory, file))
    },
    read: file => {
      paths.read.push(path.relative(directory, file))
    },
    temporary: () => isTemporary,
  })
  return paths
}

/**
 * Tells what some code does with a file, whether its calls succeed or not.
 *
 * @param state - Whether the file is there before, or missing, also in a
 *   directory that the code made under a name of its own (`new`).
 * @param use - Code that gets the path of the file.
 * @returns What was reported of it: `read`, `changed` and `written`.
 */
async function describeUse(
  state: 'missing' | 'there' | 'new',
  use: (file: string) => unknown,
): Promise<string> {
  let file = path.join(directory, 'used.txt')
  rmSync(file, { recursive: true, force: true })
  if (state === 'there') {
    writeFileSync(file, 'old')
  }
  let paths = record(state === 'new')
  try {
    await use(file)
  } catch {}
  trackFileReads(null)
  return (['read', 'changed', 'written'] as const)
    .filter(kind => paths[kind].includes('used.txt'))
    .join(' ')
}

/**
 * Creates a directory tree in the directory of the tests: a file, a directory
 * with a directory and a file in it, a `node_modules` directory with a package
 * and a link to a directory.
 *
 * @param name - Name of the tree's directory.
 * @returns Absolute path of the tree.
 */
function createTree(name: string): string {
  let tree = path.join(directory, name)
  mkdirSync(path.join(tree, 'sub/deep'), { recursive: true })
  mkdirSync(path.join(tree, 'node_modules/package'), { recursive: true })
  writeFileSync(path.join(tree, 'a.txt'), '')
  writeFileSync(path.join(tree, 'sub/deep/b.txt'), '')
  symlinkSync(path.join(tree, 'sub'), path.join(tree, 'link'))
  return tree
}

/**
 * Takes the prototype of a function away, so that turning it into a number
 * throws.
 *
 * @param callback - Function to change.
 * @returns The same function.
 */
function withoutPrototype(callback: () => void): () => void {
  Object.setPrototypeOf(callback, null)
  return callback
}

describe('trackFileReads', () => {
  hideOuterSlots()

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-reads-'))
    writeFileSync(path.join(directory, 'a.json'), '{}')
  })

  afterAll(async () => {
    trackFileReads(null)
    await rm(directory, { recursive: true, force: true })
  })

  it('reports files read through every form of node:fs', async () => {
    let paths = record()

    expect(readFileSync(path.join(directory, 'a.json'), 'utf8')).toBe('{}')
    await expect(
      readFile(path.join(directory, 'a.json'), 'utf8'),
    ).resolves.toBe('{}')
    await expect(
      fs.promises.readdir(pathToFileURL(directory)),
    ).resolves.toContain('a.json')
    await expect(readdir(directory)).resolves.toContain('a.json')
    await expect(
      fs.promises.access(path.join(directory, 'missing.json')),
    ).rejects.toThrow()
    expect(existsSync(Buffer.from(path.join(directory, 'b.json')))).toBe(false)
    expect(statSync(path.join(directory, 'a.json')).isFile()).toBe(true)
    await expect(
      fs.promises.lstat(path.join(directory, 'a.json')),
    ).resolves.toBeDefined()
    closeSync(
      (openSync as (file: string) => number)(path.join(directory, 'a.json')),
    )
    closeSync(openSync(path.join(directory, 'a.json'), 'r+'))
    closeSync(openSync(path.join(directory, 'a.json'), fs.constants.O_RDONLY))
    closeSync(openSync(path.join(directory, 'w.json'), 'w'))
    closeSync(
      openSync(
        path.join(directory, 'n.json'),
        fs.constants.O_CREAT | fs.constants.O_WRONLY,
      ),
    )
    await new Promise(resolve => {
      createReadStream(path.join(directory, 'a.json'))
        .on('close', resolve)
        .resume()
    })
    await new Promise<void>(resolve => {
      createWriteStream(path.join(directory, 's.json')).end(() => {
        resolve()
      })
    })
    fs.copyFileSync(
      path.join(directory, 'a.json'),
      path.join(directory, 'c.json'),
    )
    expect(() => readFileSync(new URL('data:,x') as never)).toThrow()

    expect(paths.read).toStrictEqual([
      'a.json',
      'a.json',
      '',
      '',
      'missing.json',
      'b.json',
      'a.json',
      'a.json',
      'a.json',
      'a.json',
      'a.json',
      'a.json',
      'a.json',
      'a.json',
    ])
    expect(paths.changed).toStrictEqual([
      'a.json',
      'w.json',
      'n.json',
      's.json',
      's.json',
      'c.json',
    ])
    expect(paths.written).toStrictEqual(['w.json', 's.json', 'c.json'])
  })

  it.each<[number | string, string, string]>([
    ['r', 'read', 'read'],
    ['rs+', 'read changed', 'read changed'],
    ['w', 'changed written', 'changed written'],
    ['w+', 'changed written', 'changed written'],
    ['wx', 'read changed', 'read changed'],
    ['a', 'changed', 'changed'],
    ['a+', 'read changed', 'read changed'],
    ['wx+', 'read changed', 'read changed'],
    ['ax+', 'read changed', 'read changed'],
    [fs.constants.O_RDONLY, 'read', 'read'],
    [fs.constants.O_WRONLY, 'read changed', 'read changed'],
    [fs.constants.O_RDWR, 'read changed', 'read changed'],
    [
      fs.constants.O_WRONLY | fs.constants.O_TRUNC,
      'read changed',
      'read changed',
    ],
    [
      fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_EXCL,
      'read changed',
      'read changed',
    ],
    [fs.constants.O_RDWR | fs.constants.O_EXCL, 'read changed', 'read changed'],
    [
      fs.constants.O_RDWR | fs.constants.O_CREAT,
      'read changed',
      'read changed',
    ],
    [fs.constants.O_WRONLY | fs.constants.O_CREAT, 'changed', 'changed'],
    [fs.constants.O_TRUNC, 'read changed', 'read changed'],
    [
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC,
      'changed written',
      'changed written',
    ],
    [fs.constants.O_CREAT, 'read changed', 'read changed'],
    [
      fs.constants.O_CREAT | fs.constants.O_EXCL,
      'read changed',
      'read changed',
    ],
  ])(
    'reports a file that a call opens with the flags %s as %s when it is there, else as %s',
    async (flags, there, missing) => {
      /**
       * Opens a file and closes it.
       *
       * @param file - Absolute path.
       */
      function useSync(file: string): void {
        closeSync(openSync(file, flags))
      }
      /**
       * Does the same through a promise.
       *
       * @param file - Absolute path.
       */
      async function use(file: string): Promise<void> {
        let handle = await fs.promises.open(file, flags)
        await handle.close()
      }

      await expect(describeUse('there', useSync)).resolves.toBe(there)
      await expect(describeUse('missing', useSync)).resolves.toBe(missing)
      await expect(describeUse('there', use)).resolves.toBe(there)
      await expect(describeUse('missing', use)).resolves.toBe(missing)
    },
  )

  it.each<[number | string, string]>([
    ['r', 'read'],
    ['r+', 'read changed'],
    ['w', 'changed written'],
    ['wx', 'changed written'],
    ['a', 'changed written'],
    ['a+', 'changed written'],
    [fs.constants.O_RDWR | fs.constants.O_CREAT, 'changed written'],
    [fs.constants.O_CREAT, 'changed written'],
    [fs.constants.O_CREAT | fs.constants.O_EXCL, 'changed written'],
  ])(
    'reports a missing file in a directory of its own that a call opens with the flags %s as %s',
    async (flags, use) => {
      await expect(
        describeUse('new', file => {
          closeSync(openSync(file, flags))
        }),
      ).resolves.toBe(use)
    },
  )

  it.each<{
    use(file: string): unknown
    missing: string
    there: string
    what: string
  }>([
    {
      use: file => {
        writeFileSync(file, 'new', 'utf8')
      },
      missing: 'changed written',
      there: 'changed written',
      what: 'a new text',
    },
    {
      use: file => {
        writeFileSync(file, 'new', { flag: 'wx' })
      },
      what: 'a text for a file that must be missing',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => fs.promises.writeFile(file, 'new', { flag: 'wx' }),
      what: 'the same through a promise',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file =>
        new Promise(resolve => {
          // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
          fs.writeFile(file, 'new', { flag: 'wx' }, resolve)
        }),
      what: 'the same with a callback',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.appendFileSync(file, 'new')
      },
      what: 'an appended text',
      missing: 'changed',
      there: 'changed',
    },
    {
      use: file => {
        fs.appendFileSync(file, 'new', { flag: 'a+' })
      },
      what: 'an appended text that lets the code read',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.appendFileSync(file, 'new', { flags: 'w' } as never)
      },
      what: 'an appended text with an option that only streams take',
      missing: 'changed',
      there: 'changed',
    },
    {
      use: file => {
        writeFileSync(file, 'new', { flags: 'a' } as never)
      },
      what: 'a new text with an option that only streams take',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file => {
        writeFileSync(file, 'new', (() => {}) as never)
      },
      what: 'a new text and a function that nobody calls',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file => fs.promises.writeFile(file, 'new', (() => {}) as never),
      what: 'the same through a promise and the function',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file =>
        new Promise(resolve => {
          createWriteStream(file, { fd: openSync(devNull, 'w') })
            .on('close', resolve)
            .end()
        }),
      what: 'a stream into another file that is open',
      missing: '',
      there: '',
    },
    {
      use: file =>
        new Promise(resolve => {
          createReadStream(file, { fd: openSync(devNull, 'r') })
            .on('close', resolve)
            .resume()
        }),
      what: 'a stream from another file that is open',
      missing: '',
      there: '',
    },
    {
      use: file =>
        new Promise(resolve => {
          createWriteStream(file, { fd: null as never })
            .on('close', resolve)
            .end()
        }),
      what: 'a stream without a descriptor',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file =>
        new Promise(resolve => {
          createWriteStream(file, { flags: 'r+' })
            .on('error', resolve)
            .end(resolve)
        }),
      what: 'a stream over what is there',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file =>
        new Promise(resolve => {
          createWriteStream(file, { flags: 'wx' })
            .on('error', resolve)
            .end(resolve)
        }),
      what: 'a stream into a file that must be missing',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file =>
        new Promise(resolve => {
          /**
           * Fails as `open` does for a file it may not open.
           *
           * @param given - Arguments of the call, the callback last.
           */
          function open(...given: unknown[]): void {
            ;(given.at(-1) as (error: Error) => void)(new Error('refused'))
          }
          createWriteStream(file, {
            fs: { close: fs.close, write: fs.write, open },
          }).on('error', resolve)
        }),
      what: 'a stream that does not open the file',
      missing: 'changed',
      there: 'changed',
    },
    {
      use: file => {
        fs.truncateSync(file, 1)
      },
      what: 'a shorter length',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.truncateSync(file)
      },
      missing: 'read changed',
      there: 'read changed',
      what: 'no length',
    },
    {
      use: file => fs.promises.truncate(file, 0),
      missing: 'read changed',
      what: 'a length of 0',
      there: 'read changed',
    },
    {
      use: file =>
        new Promise(resolve => {
          // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
          fs.truncate(file, resolve)
        }),
      what: 'no length, with a callback',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.chownSync(file, process.getuid!(), process.getgid!())
      },
      missing: 'read changed',
      there: 'read changed',
      what: 'an owner',
    },
    {
      use: file => {
        fs.lchownSync(file, process.getuid!(), process.getgid!())
      },
      what: 'an owner, when it is a link',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.lutimesSync(file, 1, 1)
      },
      what: 'other times, when it is a link',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        fs.chmodSync(file, 0o600)
      },
      missing: 'read changed',
      there: 'read changed',
      what: 'other rights',
    },
    {
      use: file => fs.promises.utimes(file, 1, 1),
      missing: 'read changed',
      there: 'read changed',
      what: 'other times',
    },
    {
      use: file => {
        unlinkSync(file)
      },
      there: 'changed written',
      missing: 'changed',
      what: 'a removal',
    },
    {
      what: 'a removal through a promise',
      use: file => fs.promises.rm(file),
      there: 'changed written',
      missing: 'changed',
    },
    {
      use: file =>
        new Promise(resolve => {
          // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
          fs.rm(file, { force: true }, resolve)
        }),
      what: 'a removal with a callback that may find nothing',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file => {
        rmdirSync(file)
      },
      what: 'a removal of a directory',
      missing: 'changed',
      there: 'changed',
    },
    {
      use: file => {
        fs.copyFileSync(import.meta.filename, file, fs.constants.COPYFILE_EXCL)
      },
      what: 'a copy over a missing file',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file =>
        new Promise<void>(resolve => {
          // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
          fs.copyFile(
            import.meta.filename,
            file,
            withoutPrototype(() => {
              resolve()
            }),
          )
        }),
      what: 'a copy with a callback that is no number',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file => fs.promises.copyFile(import.meta.filename, file),
      what: 'a copy over what may be there',
      missing: 'changed written',
      there: 'changed written',
    },
    {
      use: file => {
        linkSync(path.join(directory, 'a.json'), file)
      },
      what: 'another name of a file',
      missing: 'read changed',
      there: 'read changed',
    },
    {
      use: file => {
        symlinkSync('a.json', file)
      },
      missing: 'read changed',
      there: 'read changed',
      what: 'a link',
    },
    {
      use: file => {
        mkdirSync(file)
      },
      missing: 'read changed',
      what: 'a directory',
      there: 'read',
    },
    {
      use: file => {
        mkdirSync(file, { recursive: true })
      },
      what: 'a directory that may be there',
      missing: 'changed',
      there: '',
    },
    {
      use: file => fs.openAsBlob(file),
      what: 'opened as a blob',
      missing: 'read',
      there: 'read',
    },
    {
      use: file => {
        renameSync(path.join(directory, 'no-such-file'), file)
      },
      what: 'a move of a file that is not there',
      missing: 'changed',
      there: 'changed',
    },
  ])(
    'reports a file that gets $what as $there when it is there, else as $missing',
    async ({ missing, there, use }) => {
      await expect(describeUse('there', use)).resolves.toBe(there)
      await expect(describeUse('missing', use)).resolves.toBe(missing)
    },
  )

  it.each<[string, (file: string) => void]>([
    [
      'an appended text',
      file => {
        fs.appendFileSync(file, 'new')
      },
    ],
    [
      'a directory that may be there',
      file => {
        mkdirSync(path.join(file, 'deep'), { recursive: true })
      },
    ],
    [
      'a copied directory',
      file => {
        cpSync(createTree('tree-to-copy'), file, { recursive: true })
      },
    ],
    [
      'a directory',
      file => {
        mkdirSync(file)
      },
    ],
    [
      'a copy over a missing file',
      file => {
        fs.copyFileSync(import.meta.filename, file, fs.constants.COPYFILE_EXCL)
      },
    ],
    [
      'a link',
      file => {
        symlinkSync('a.json', file)
      },
    ],
    [
      'another name of a file',
      file => {
        linkSync(path.join(directory, 'a.json'), file)
      },
    ],
  ])(
    'reports a missing path in a directory of its own that gets %s as written',
    async (_what, use) => {
      await expect(describeUse('new', use)).resolves.toBe('changed written')
    },
  )

  it('reports a file that a call writes once it wrote it', () => {
    let file = path.join(directory, 'written.txt')
    let told: [string, boolean][] = []
    trackFileReads({
      change: () => {
        told.push(['change', existsSync(file)])
      },
      write: () => {
        told.push(['write', existsSync(file)])
      },
      temporary: () => false,
      create: () => {},
      read: () => {},
    })
    writeFileSync(file, 'new')
    trackFileReads(null)

    expect(told).toStrictEqual([
      ['change', false],
      ['write', true],
    ])
  })

  it('reports what copies, moves, links, removals and new directories read and change', async () => {
    let source = path.join(directory, 'source')
    mkdirSync(path.join(source, 'deep', 'node_modules'), { recursive: true })
    writeFileSync(path.join(source, 'deep', 'n.txt'), '1')
    writeFileSync(path.join(source, 'deep', 'node_modules', 'x.js'), '')
    let paths = record()
    mkdirSync(source, { recursive: true })
    mkdirSync(path.join(directory, 'made', 'inner'), { recursive: true })
    cpSync(source, path.join(directory, 'copy'), { recursive: true })
    cpSync(path.join(source, 'deep', 'n.txt'), path.join(directory, 'one.txt'))
    await fs.promises.copyFile(
      path.join(source, 'deep', 'n.txt'),
      path.join(directory, 'one.txt'),
    )
    renameSync(path.join(directory, 'one.txt'), path.join(directory, 'two.txt'))
    symlinkSync('two.txt', path.join(directory, 'link.txt'))
    symlinkSync(
      Buffer.from(path.join(directory, 'two.txt')),
      path.join(directory, 'link-b.txt'),
    )
    linkSync(path.join(directory, 'two.txt'), path.join(directory, 'hard.txt'))
    unlinkSync(path.join(directory, 'hard.txt'))
    rmSync(path.join(directory, 'copy'), { recursive: true })
    rmdirSync(path.join(directory, 'made', 'inner'))

    expect(() => {
      cpSync(path.join(directory, 'gone'), path.join(directory, 'gone-copy'))
    }).toThrow()

    expect(paths.read).toStrictEqual([
      'source',
      'source/deep',
      'source/deep/n.txt',
      'source/deep/node_modules',
      'source/deep/node_modules/x.js',
      'source/deep/n.txt',
      'source/deep/n.txt',
      'one.txt',
      'two.txt',
      'link.txt',
      'two.txt',
      'link-b.txt',
      'two.txt',
      'hard.txt',
      'gone',
    ])
    expect(paths.written).toStrictEqual([
      'copy/deep/n.txt',
      'copy/deep/node_modules/x.js',
      'one.txt',
      'one.txt',
      'one.txt',
      'two.txt',
      'hard.txt',
      'copy',
      'made/inner',
    ])
    expect(paths.changed).toStrictEqual([
      'made/inner',
      'made',
      'copy',
      'one.txt',
      'one.txt',
      'one.txt',
      'two.txt',
      'link.txt',
      'link-b.txt',
      'hard.txt',
      'hard.txt',
      'copy',
      'made/inner',
      'gone-copy',
    ])
  })

  it('reports no read in node_modules for a cp with a filter, which the walk cannot ask', () => {
    let source = path.join(directory, 'project')
    mkdirSync(path.join(source, 'node_modules', 'a'), { recursive: true })
    writeFileSync(path.join(source, 'node_modules', 'a', 'index.js'), '')
    writeFileSync(path.join(source, 'n.txt'), '1')
    let paths = record()
    cpSync(source, path.join(directory, 'copy'), {
      filter: file => !file.includes('node_modules'),
      recursive: true,
    })

    expect(paths.read).toStrictEqual(['project', 'project/n.txt'])
  })

  it('reports what a cp that follows links reads behind each of them', () => {
    let real = path.join(directory, 'followed', 'real')
    let source = path.join(directory, 'followed', 'source')
    mkdirSync(path.join(real, 'deep'), { recursive: true })
    writeFileSync(path.join(real, 'deep', 'n.txt'), '1')
    mkdirSync(source)
    symlinkSync('../real', path.join(source, 'folder'))
    symlinkSync('../real/deep/n.txt', path.join(source, 'n.txt'))
    symlinkSync('../real', path.join(source, 'second'))
    let paths = record()
    cpSync(source, path.join(directory, 'followed', 'copy'), {
      dereference: true,
      recursive: true,
    })
    let followed = paths.read.length
    cpSync(source, path.join(directory, 'followed', 'links'), {
      recursive: true,
    })
    trackFileReads(null)

    let entries = [
      '',
      'folder',
      'n.txt',
      'second',
      'folder/deep',
      'second/deep',
      'folder/deep/n.txt',
      'second/deep/n.txt',
    ]

    expect(paths.read.slice(0, followed)).toStrictEqual(
      entries.map(file => path.join('followed/source', file)),
    )
    expect(paths.read.slice(followed)).toStrictEqual(
      entries.slice(0, 4).map(file => path.join('followed/source', file)),
    )
    expect(paths.written).toStrictEqual([
      'followed/copy/n.txt',
      'followed/copy/folder/deep/n.txt',
      'followed/copy/second/deep/n.txt',
      'followed/links/folder',
      'followed/links/n.txt',
      'followed/links/second',
    ])
  })

  it.each([
    {
      read: ['', 'link', 'link/link'],
      where: 'to the folder it is in',
      to: '.',
    },
    { where: 'that leads nowhere', read: ['', 'link'], to: 'missing' },
  ])('ends in a cp that follows a link $where', ({ read, to }) => {
    let source = path.join(directory, `linked-${to}`)
    mkdirSync(source)
    symlinkSync(to, path.join(source, 'link'))
    let paths = record()
    try {
      cpSync(source, path.join(directory, `linked-${to}-copy`), {
        dereference: true,
        recursive: true,
      })
    } catch {}

    expect(paths.read).toStrictEqual(
      read.map(file => path.join(`linked-${to}`, file)),
    )
  })

  it.skipIf(CHECKS_ITSELF)(
    'reports every file of a copy with errorOnExist that has more of them than a call takes arguments',
    () => {
      let source = path.join(directory, 'many')
      let shared = path.join(directory, 'many-shared')
      let names = Array.from({ length: 400 }, (_value, index) => `${index}`)
      mkdirSync(source)
      mkdirSync(shared)
      for (let name of names) {
        writeFileSync(path.join(shared, name), '')
        symlinkSync(shared, path.join(source, name))
      }
      let paths = record()

      expect(() => {
        cpSync(source, path.join(directory, 'a.json'), {
          errorOnExist: true,
          dereference: true,
          recursive: true,
          force: false,
        })
      }).toThrow('directory')
      expect(
        paths.read.filter(file => file.startsWith(`many${path.sep}`)),
      ).toHaveLength(names.length + names.length ** 2)
      expect(paths.read).toContain(path.join('a.json', '399', '399'))
    },
  )

  it('reports the copies of cp once it succeeded, and none that a filter, force: false or verbatimSymlinks may make other than its source, but as read with errorOnExist', async () => {
    let source = path.join(directory, 'copied')
    mkdirSync(path.join(source, 'deep'), { recursive: true })
    writeFileSync(path.join(source, 'deep', 'n.txt'), '1')
    mkdirSync(path.join(directory, 'kept', 'deep'), { recursive: true })
    writeFileSync(path.join(directory, 'kept', 'deep', 'n.txt'), 'kept')
    let paths = record()
    cpSync(source, path.join(directory, 'kept'), {
      recursive: true,
      force: false,
    })
    cpSync(source, path.join(directory, 'filtered'), {
      filter: () => true,
      recursive: true,
    })
    cpSync(source, path.join(directory, 'verbatim'), {
      verbatimSymlinks: true,
      recursive: true,
    })
    await fs.promises.cp(source, path.join(directory, 'filtered-promised'), {
      filter: () => true,
      recursive: true,
    })
    expect(() => {
      cpSync(source, path.join(directory, 'kept'), {
        errorOnExist: true,
        recursive: true,
        force: false,
      })
    }).toThrow()
    let looked = paths.read.filter(file => file.startsWith('kept'))
    let skipped = [...paths.written]
    await fs.promises.cp(source, path.join(directory, 'promised'), {
      recursive: true,
    })
    await new Promise<void>((resolve, reject) => {
      // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
      fs.cp(
        source,
        path.join(directory, 'called'),
        { recursive: true },
        error => {
          if (error) {
            reject(error)
          } else {
            resolve()
          }
        },
      )
    })

    expect(looked).toStrictEqual(['kept', 'kept/deep', 'kept/deep/n.txt'])
    expect(skipped).toStrictEqual([])
    expect(paths.written.slice(skipped.length)).toStrictEqual([
      'promised/deep/n.txt',
      'called/deep/n.txt',
    ])
    expect(
      readFileSync(path.join(directory, 'kept', 'deep', 'n.txt'), 'utf8'),
    ).toBe('kept')
  })

  it('leaves a rejection of mkdtemp that nobody handles unhandled', async () => {
    let listeners = process.listeners('unhandledRejection')
    let reasons: unknown[] = []
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', reason => {
      reasons.push(reason)
    })
    try {
      record()
      void fs.promises.mkdtemp(path.join(directory, 'missing/temp-'))
      await wait(50)
    } finally {
      process.removeAllListeners('unhandledRejection')
      for (let listener of listeners) {
        process.on('unhandledRejection', listener)
      }
    }

    expect(reasons).toHaveLength(1)
    expect(reasons[0]).toBeInstanceOf(Error)
  })

  it('reports the directory that each form of mkdtemp made once it gives it, and nothing when it fails', async () => {
    let paths = record()
    let base = path.join(directory, 'temp-')
    let plain = mkdtempSync(base)
    let buffer = mkdtempSync(base, { encoding: 'buffer' })
    let promised = await fs.promises.mkdtemp(base)
    let called = await new Promise<string>((resolve, reject) => {
      // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
      fs.mkdtemp(base, (error, folder) => {
        if (error) {
          reject(error)
        } else {
          resolve(folder)
        }
      })
    })
    let disposable = fs.mkdtempDisposableSync(base)
    let disposed = await fs.promises.mkdtempDisposable(base)
    let failed = await new Promise<unknown>(resolve => {
      // eslint-disable-next-line node/prefer-promises/fs -- The callback form is under test.
      fs.mkdtemp(path.join(directory, 'missing/temp-'), error => {
        resolve(error)
      })
    })
    await expect(
      fs.promises.mkdtemp(path.join(directory, 'missing/temp-')),
    ).rejects.toThrow()
    await new Promise(resolve => {
      setImmediate(resolve)
    })
    let made = [
      plain,
      buffer.toString(),
      promised,
      called,
      disposable.path,
      disposed.path,
    ].map(folder => path.relative(directory, folder))

    expect(failed).toBeInstanceOf(Error)
    expect(paths).toStrictEqual({
      created: made,
      changed: [],
      written: [],
      read: [],
    })
  })

  it('reports the file that process.loadEnvFile reads, .env without a path', () => {
    let cwd = process.cwd()
    let folder = fs.realpathSync(directory)
    let paths = record()
    process.chdir(folder)
    try {
      expect(() => {
        process.loadEnvFile('settings.env')
      }).toThrow('ENOENT')
      expect(() => {
        process.loadEnvFile()
      }).toThrow('ENOENT')
    } finally {
      process.chdir(cwd)
    }
    trackFileReads(null)

    expect(paths.read.map(file => path.resolve(directory, file))).toStrictEqual(
      [path.join(folder, 'settings.env'), path.join(folder, '.env')],
    )
  })

  it('reports a file read through a URL of another realm, which Node takes by its shape', () => {
    let paths = record()
    writeFileSync(path.join(directory, 'realm.json'), '{}')
    let { pathname, protocol, hostname, href } = pathToFileURL(
      path.join(directory, 'realm.json'),
    )

    expect(
      readFileSync({ pathname, protocol, hostname, href } as never, 'utf8'),
    ).toBe('{}')

    expect(paths.read).toStrictEqual(['realm.json'])
  })

  it('reports nothing for a call without a path, whose error reaches the code', () => {
    let paths = record()

    expect(() => {
      fs.renameSync(null as never, path.join(directory, 'moved.json'))
    }).toThrow('null')
    expect(() => {
      cpSync(null as never, path.join(directory, 'copied'))
    }).toThrow('null')
    expect(() => {
      cpSync(path.join(directory, 'a.json'), null as never)
    }).toThrow('null')
    expect(() => {
      fs.unlinkSync(null as never)
    }).toThrow('null')
    expect(paths.changed).toStrictEqual(['moved.json', 'copied'])
    expect(paths.written).toStrictEqual([])
    expect(paths.read).toStrictEqual(['a.json'])
  })

  it('stops reporting without a receiver and ignores descriptors', () => {
    let paths = record()
    let descriptor = openSync(path.join(directory, 'a.json'), 'r')
    readFileSync(descriptor)
    closeSync(descriptor)
    let output = openSync(path.join(directory, 'd.json'), 'w')
    writeFileSync(output, '{}')
    closeSync(output)
    trackFileReads(null)
    readFileSync(path.join(directory, 'a.json'))

    expect(paths.read).toStrictEqual(['a.json'])
    expect(paths.written).toStrictEqual(['d.json'])
    expect(fs.readFileSync.name).toBe('readFileSync')
  })

  it('reports every directory a recursive listing reads', async () => {
    let tree = createTree('tree')
    let walked = ['', 'node_modules', 'sub', 'sub/deep'].map(file =>
      path.join('tree', file),
    )
    let followed = [
      ...walked,
      path.join('tree', 'link'),
      path.join('tree', 'link/deep'),
    ]
    let paths = record()
    fs.readdirSync(tree, { withFileTypes: true, recursive: true })
    await readdir(tree, { recursive: true })
    let opened = await fs.promises.opendir(tree, { recursive: true })
    await opened.close()
    fs.opendirSync(tree, { recursive: 1 } as never).closeSync()
    fs.readdirSync(tree)
    fs.readdirSync(tree, 'utf8')
    expect(() =>
      fs.readdirSync(path.join(tree, 'missing'), { recursive: true }),
    ).toThrow('ENOENT')
    trackFileReads(null)

    expect(paths.read.slice(0, 12).toSorted()).toStrictEqual(
      [...followed, ...followed].toSorted(),
    )
    expect(paths.read.slice(12, 20).toSorted()).toStrictEqual(
      [...walked, ...walked].toSorted(),
    )
    expect(paths.read.slice(20)).toStrictEqual([
      'tree',
      'tree',
      path.normalize('tree/missing'),
    ])
  })

  it('follows each link once in a recursive listing', () => {
    let tree = path.join(directory, 'loop')
    mkdirSync(path.join(tree, 'sub'), { recursive: true })
    symlinkSync(tree, path.join(tree, 'sub', 'back'))
    symlinkSync(path.join(tree, 'gone'), path.join(tree, 'broken'))
    writeFileSync(path.join(directory, 'loop-file.txt'), '')
    symlinkSync(
      path.join(directory, 'loop-file.txt'),
      path.join(tree, 'file-link'),
    )
    let paths = record()
    try {
      fs.readdirSync(tree, { recursive: true })
    } catch {}
    trackFileReads(null)

    expect(paths.read).toStrictEqual(
      ['', 'sub', 'sub/back', 'sub/back/sub', 'sub/back/sub/back'].map(file =>
        path.join('loop', file),
      ),
    )
  })

  it('calls no function code replaced after this module loaded', () => {
    let tree = createTree('replaced')
    let link = path.join(tree, 'new-link')
    let made = path.join(tree, 'made/inner')
    let fromUrl = pathToFileURL(path.join(tree, 'from-url'))
    let fromBuffer = Buffer.from(path.join(tree, 'from-buffer'))
    let read: string[] = []
    let written: string[] = []
    trackFileReads({
      write: file => {
        written.push(file)
      },
      read: file => {
        read.push(file)
      },
      temporary: () => true,
      change: () => {},
      create: () => {},
    })
    let spies = [
      vi.spyOn(Object, 'hasOwn'),
      vi.spyOn(url, 'fileURLToPath'),
      vi.spyOn(Buffer, 'isBuffer'),
      vi.spyOn(path, 'resolve'),
      vi.spyOn(path, 'dirname'),
      vi.spyOn(path, 'join'),
    ]
    syncBuiltinESMExports()
    existsSync(fromUrl)
    existsSync(fromBuffer)
    mkdirSync(made, { recursive: true })
    symlinkSync('a.txt', link)
    fs.opendirSync(tree, { recursive: true }).closeSync()
    let calls = spies.map(spy => spy.mock.calls.length)
    vi.restoreAllMocks()
    syncBuiltinESMExports()
    trackFileReads(null)

    expect(calls).toStrictEqual([0, 0, 0, 0, 0, 0])
    expect(read.slice(0, 4)).toStrictEqual([
      path.join(tree, 'from-url'),
      path.join(tree, 'from-buffer'),
      path.join(tree, 'a.txt'),
      tree,
    ])
    expect(read).toContain(path.join(tree, 'sub/deep'))
    expect(written).toStrictEqual([made, path.dirname(made), link])
  })

  it('reports nothing for a relative path once the working directory is gone, and the call goes on', () => {
    let gone = path.join(directory, 'gone')
    let cwd = process.cwd()
    mkdirSync(gone)
    process.chdir(gone)
    try {
      rmdirSync(gone)
      let paths = record()
      let found = existsSync('missing.json')
      trackFileReads(null)

      expect(found).toBe(false)
      expect(paths.read).toStrictEqual([])
    } finally {
      process.chdir(cwd)
    }
  })

  it("leaves out the names of Node's own modules, which what maps a stack asks for as files", () => {
    let paths = record()
    let found = fs.existsSync('node:internal/timers')
    fs.existsSync(path.join(directory, 'node:18'))
    trackFileReads(null)

    expect(found).toBe(false)
    expect(paths.read).toStrictEqual(['node:18'])
  })

  it.runIf(typeof Reflect.get(fs, 'globSync') === 'function')(
    'reports every directory a glob may read',
    () => {
      let tree = createTree('glob')
      let globSync = Reflect.get(fs, 'globSync') as (
        pattern: string[] | string,
        options?: object,
      ) => string[]
      let paths = record()
      globSync(['sub/**/*.txt', 'sub/*/../*.txt'], { cwd: tree })
      globSync(path.join(tree, 'a.txt'))
      globSync('glob/sub/*', { cwd: pathToFileURL(directory) })
      vi.spyOn(process, 'cwd').mockReturnValue(path.join(tree, 'sub'))
      globSync('deep/*')
      vi.restoreAllMocks()
      expect(() => globSync([1] as never)).toThrow(TypeError)
      trackFileReads(null)

      expect(paths.read).toStrictEqual(
        [
          'sub',
          'sub/deep',
          '',
          'link',
          'node_modules',
          'sub',
          'link/deep',
          'sub/deep',
          'a.txt',
          'sub',
          'sub/deep',
        ].map(file => path.join('glob', file)),
      )
    },
  )

  it.runIf(typeof Reflect.get(fs, 'globSync') === 'function')(
    'reports a directory above that a glob names only in braces, and one that several members start in once',
    () => {
      let tree = createTree('braces')
      let globSync = Reflect.get(fs, 'globSync') as (
        pattern: string,
        options: object,
      ) => string[]
      let paths = record()
      let found = globSync('{deep,../node_modules}/*', {
        cwd: path.join(tree, 'sub'),
      })
      globSync('sub/{deep/*,b*}.{txt,md}', { cwd: tree })
      trackFileReads(null)

      expect(found.toSorted()).toStrictEqual(
        ['../node_modules/package', 'deep/b.txt'].map(file =>
          path.normalize(file),
        ),
      )
      expect(paths.read).toStrictEqual(
        ['sub/deep', 'node_modules', 'sub/deep', 'sub'].map(file =>
          path.join('braces', file),
        ),
      )
    },
  )

  it.runIf(typeof Reflect.get(fs, 'globSync') === 'function')(
    'reports the directory that a glob names with backslashes, which Node takes for slashes',
    () => {
      let tree = createTree('backslashes')
      let globSync = Reflect.get(fs, 'globSync') as (
        pattern: string,
        options: object,
      ) => string[]
      let paths = record()
      let found = globSync(String.raw`..\node_modules\*`, {
        cwd: path.join(tree, 'sub'),
      })
      trackFileReads(null)

      expect(found).toStrictEqual([path.normalize('../node_modules/package')])
      expect(paths.read).toStrictEqual([
        path.join('backslashes', 'node_modules'),
      ])
    },
  )

  it.runIf(typeof Reflect.get(fs, 'glob') === 'function')(
    'reports what an asynchronous glob reads, not its own calls',
    async () => {
      let tree = createTree('async-glob')
      let glob = Reflect.get(fs.promises, 'glob') as (
        pattern: string,
        options: object,
      ) => AsyncIterableIterator<string>
      let globCallback = Reflect.get(fs, 'glob') as (
        pattern: string,
        options: object,
        callback: (error: Error | null, matches: string[]) => void,
      ) => void
      let paths = record()
      let matches: string[] = []
      let iterator = glob('sub/**/*', { cwd: tree })
      for await (let match of iterator) {
        matches.push(match)
        readFileSync(path.join(tree, 'a.txt'))
      }
      let first = glob('*.txt', { cwd: tree })
      await first.next()
      await first.return!(undefined)
      let found = await new Promise<string[]>((resolve, reject) => {
        globCallback('sub/*', { cwd: tree }, (error, files) => {
          readFileSync(path.join(tree, 'a.txt'))
          if (error) {
            reject(error)
          } else {
            resolve(files)
          }
        })
      })
      trackFileReads(null)

      expect(matches.toSorted()).toStrictEqual(
        [
          path.normalize('sub/deep'),
          path.normalize('sub/deep/b.txt'),
        ].toSorted(),
      )
      expect(found).toStrictEqual([path.normalize('sub/deep')])
      expect(paths.read).toStrictEqual(
        ['sub', 'sub/deep', 'a.txt', 'a.txt', '', 'sub', 'a.txt'].map(file =>
          path.join('async-glob', file),
        ),
      )
    },
  )
})
