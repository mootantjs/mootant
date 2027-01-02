import {
  appendFileSync,
  writeFileSync,
  truncateSync,
  realpathSync,
  readFileSync,
  copyFileSync,
  symlinkSync,
  readdirSync,
  mkdtempSync,
  existsSync,
  mkdirSync,
  lstatSync,
  constants,
  closeSync,
  chmodSync,
  openSync,
  linkSync,
  cpSync,
} from 'node:fs'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { trackFileInputs } from '../../../adapters/shared/track-file-inputs'
import { hideOuterSlots } from '../../helpers/hide-outer-slots'

describe('trackFileInputs', () => {
  hideOuterSlots()

  let directory = ''

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-file-inputs-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true })
  })

  /**
   * Gives the path of a file in the directory of the test.
   *
   * @param name - Path relative to the directory.
   * @returns Absolute path.
   */
  function file(name: string): string {
    return path.join(directory, name)
  }

  /**
   * Tells whether a path is in the directory of the test.
   *
   * @param read - Absolute path read.
   * @returns Whether it counts.
   */
  function accept(read: string): boolean {
    return read.startsWith(directory + path.sep)
  }

  /**
   * Tells whether a path is the source that the tests link to.
   *
   * @param read - Absolute path read.
   * @returns Whether it is.
   */
  function isSource(read: string): boolean {
    return read === file('source')
  }

  it('counts the reads the filter accepts, a missing file included', () => {
    writeFileSync(file('b.json'), '')
    writeFileSync(file('a.json'), '')
    let tracking = trackFileInputs(accept)
    readFileSync(file('b.json'))
    readFileSync(file('a.json'))
    existsSync(file('missing.json'))
    existsSync(path.join(tmpdir(), 'mootant-outside-the-filter.json'))
    let live = [...tracking.files]
    let result = tracking.stop()

    expect(live).toStrictEqual([
      file('b.json'),
      file('a.json'),
      file('missing.json'),
    ])
    expect(result).toStrictEqual({
      files: [file('a.json'), file('b.json'), file('missing.json')],
      modified: [],
    })
  })

  it('takes in what the code reads and changes in another way than through node:fs', () => {
    let tracking = trackFileInputs(accept)
    tracking.read(file('a.json'))
    tracking.write(file('a.json'))
    tracking.write(file('own.json'))
    tracking.read(file('own.json'))
    tracking.change(file('b.json'))
    tracking.read(file('b.json'))
    tracking.read(path.join(tmpdir(), 'mootant-outside-the-filter.json'))

    expect(tracking.owns(file('own.json'))).toBe(true)
    expect(tracking.owns(file('b.json'))).toBe(false)
    expect(tracking.stop()).toStrictEqual({
      modified: [file('a.json'), file('b.json')],
      files: [file('a.json'), file('b.json')],
    })
  })

  it('leaves out a path the code wrote before it read it, but not one it only read', () => {
    writeFileSync(file('own.json'), 'old')
    writeFileSync(file('input.json'), 'old')
    let tracking = trackFileInputs(accept)
    writeFileSync(file('own.json'), 'new')
    readFileSync(file('own.json'))
    readFileSync(file('input.json'))

    expect(tracking.owns(file('own.json'))).toBe(true)
    expect(tracking.owns(file('input.json'))).toBe(false)
    expect(tracking.stop()).toStrictEqual({
      files: [file('input.json')],
      modified: [],
    })
  })

  it('leaves out a path the code wrote, also after a later write of it failed', async () => {
    writeFileSync(file('input.json'), 'old')
    let tracking = trackFileInputs(accept)
    writeFileSync(file('own.json'), 'new')
    let outcomes = await Promise.allSettled(
      ['own.json', 'input.json', 'other.json'].map(name =>
        writeFile(file(name), 'late', {
          flag: name === 'other.json' ? 'w' : 'wx',
        }),
      ),
    )
    for (let name of ['own.json', 'input.json', 'other.json']) {
      readFileSync(file(name))
    }

    expect(outcomes.map(({ status }) => status)).toStrictEqual([
      'rejected',
      'rejected',
      'fulfilled',
    ])
    expect(tracking.stop()).toStrictEqual({
      modified: [file('input.json')],
      files: [file('input.json')],
    })
  })

  it.each<[string, (name: string) => void]>([
    [
      'a write that failed',
      name => {
        expect(() => {
          writeFileSync(name, '{}', { flag: 'wx' })
        }).toThrow('EEXIST')
      },
    ],
    [
      'an append',
      name => {
        appendFileSync(name, '')
      },
    ],
    [
      'a descriptor',
      name => {
        closeSync(openSync(name, 'r+'))
      },
    ],
  ])('keeps a file that %s left with what was in it', (_what, use) => {
    writeFileSync(file('settings.json'), '{}')
    let tracking = trackFileInputs(accept)
    use(file('settings.json'))
    readFileSync(file('settings.json'))

    expect(tracking.owns(file('settings.json'))).toBe(false)
    expect(tracking.stop()).toStrictEqual({
      modified: [file('settings.json')],
      files: [file('settings.json')],
    })
  })

  it.each<[string, (place: string) => void]>([
    [
      'an append',
      place => {
        appendFileSync(place, 'x')
        readFileSync(place)
      },
    ],
    [
      'a descriptor for a+',
      place => {
        let descriptor = openSync(place, 'a+')
        readFileSync(descriptor)
        closeSync(descriptor)
      },
    ],
    [
      'a new directory',
      place => {
        mkdirSync(place, { recursive: true })
        readdirSync(place)
      },
    ],
    [
      'a directory that must be missing',
      place => {
        mkdirSync(place)
        readdirSync(place)
      },
    ],
    [
      'a write that wants it missing',
      place => {
        writeFileSync(place, 'x', { flag: 'wx' })
        readFileSync(place)
      },
    ],
    [
      'a link',
      place => {
        symlinkSync(import.meta.filename, place)
        lstatSync(place)
      },
    ],
    [
      'a copy of a directory',
      place => {
        cpSync(import.meta.dirname, place, { recursive: true })
        readdirSync(place)
      },
    ],
  ])(
    'counts a missing path that %s would keep if it were there, but none in a directory mkdtemp made',
    (_what, use) => {
      let tracking = trackFileInputs(accept)
      let temporary = mkdtempSync(file('temp-'))
      use(path.join(temporary, 'made'))
      let own = [...tracking.files]
      use(file('made'))

      expect(own).toStrictEqual([])
      expect(tracking.stop()).toStrictEqual({
        modified: [file('made')],
        files: [file('made')],
      })
    },
  )

  it.each<[string, (place: string) => void]>([
    [
      'a write',
      place => {
        writeFileSync(place, 'x', { flag: 'wx' })
      },
    ],
    [
      'a copy',
      place => {
        copyFileSync(import.meta.filename, place, constants.COPYFILE_EXCL)
      },
    ],
    [
      'a copy of cp',
      place => {
        cpSync(import.meta.filename, place, {
          errorOnExist: true,
          force: false,
        })
      },
    ],
    [
      'a directory',
      place => {
        mkdirSync(place)
      },
    ],
    [
      'a link',
      place => {
        symlinkSync(import.meta.filename, place)
      },
    ],
    [
      'another name of a file',
      place => {
        linkSync(file('source'), place)
      },
    ],
  ])(
    'counts the path of %s that must be missing, there or not, by its outcome alone, but none in a directory mkdtemp made',
    (_what, use) => {
      writeFileSync(file('source'), '')
      writeFileSync(file('there'), 'old')
      let tracking = trackFileInputs(read => accept(read) && !isSource(read))
      let temporary = mkdtempSync(file('temp-'))
      use(path.join(temporary, 'made'))
      let own = [...tracking.files]
      use(file('made'))

      expect(() => {
        use(file('there'))
      }).toThrow('exist')
      expect(own).toStrictEqual([])
      expect(tracking.stop().files).toStrictEqual([file('made'), file('there')])
    },
  )

  it.each<[string, (place: string) => void]>([
    [
      'a length',
      place => {
        truncateSync(place)
      },
    ],
    [
      'other rights',
      place => {
        chmodSync(place, 0o600)
      },
    ],
    [
      'an open that empties it',
      place => {
        closeSync(openSync(place, constants.O_WRONLY | constants.O_TRUNC))
      },
    ],
  ])(
    'counts the path of a file that gets %s and must be there, by its outcome alone, but none that the code wrote',
    (_what, use) => {
      writeFileSync(file('there'), 'old')
      let tracking = trackFileInputs(accept)
      writeFileSync(file('own'), 'new')
      use(file('own'))
      let own = [...tracking.files]
      use(file('there'))

      expect(() => {
        use(file('missing'))
      }).toThrow('ENOENT')
      expect(own).toStrictEqual([])
      expect(tracking.stop().files).toStrictEqual([
        file('missing'),
        file('there'),
      ])
    },
  )

  it('leaves out a directory mkdtemp made and the copies cp wrote, but not anything else in that directory or what a link leads to', () => {
    writeFileSync(file('fixture.json'), '{}')
    mkdirSync(file('kept'))
    mkdirSync(file('shared'))
    let tracking = trackFileInputs(accept)
    let temporary = mkdtempSync(file('temp-'))
    mkdirSync(file('made'))
    symlinkSync(file('shared'), file('made/link'))
    cpSync(file('fixture.json'), path.join(temporary, 'copy.json'))
    cpSync(file('fixture.json'), file('kept/copy.json'))
    for (let read of [
      temporary,
      path.join(temporary, 'copy.json'),
      path.join(temporary, 'missing.json'),
      file('made/link/data.json'),
      file('kept/copy.json'),
      file('kept/other.json'),
      file('beside.json'),
    ]) {
      existsSync(read)
    }

    expect(tracking.stop().files).toStrictEqual(
      [
        file('beside.json'),
        file('fixture.json'),
        file('kept/other.json'),
        file('made'),
        file('made/link'),
        file('made/link/data.json'),
        file('shared'),
        path.join(temporary, 'missing.json'),
      ].toSorted(),
    )
  })

  it('counts what a link in a directory mkdtemp made leads to, by the path through the link', () => {
    mkdirSync(file('shared'))
    writeFileSync(file('shared/limits.json'), '{}')
    let tracking = trackFileInputs(() => true)
    let temporary = mkdtempSync(file('temp-'))
    symlinkSync(file('shared'), path.join(temporary, 'link'))
    for (let read of [
      path.join(temporary, 'link/limits.json'),
      path.join(temporary, 'link/missing.json'),
    ]) {
      existsSync(read)
    }

    expect(tracking.stop().files).toStrictEqual(
      [
        file('shared'),
        path.join(temporary, 'link/limits.json'),
        path.join(temporary, 'link/missing.json'),
      ].toSorted(),
    )
  })

  it('counts what a cp that follows links copies from behind one, by the path through the link, and not the copy', () => {
    mkdirSync(file('shared'))
    writeFileSync(file('shared/limits.json'), '{}')
    mkdirSync(file('source'))
    symlinkSync(file('shared'), file('source/link'))
    let tracking = trackFileInputs(accept)
    let temporary = mkdtempSync(file('temp-'))
    cpSync(file('source'), temporary, { dereference: true, recursive: true })
    readFileSync(path.join(temporary, 'link/limits.json'))

    expect(tracking.stop().files).toStrictEqual(
      [
        file('source'),
        file('source/link'),
        file('source/link/limits.json'),
      ].toSorted(),
    )
  })

  it('counts a copy of what cp copies but its walk of the source leaves out, such as .git', () => {
    mkdirSync(file('repository/.git'), { recursive: true })
    writeFileSync(file('repository/.git/HEAD'), 'ref: refs/heads/main\n')
    let tracking = trackFileInputs(accept)
    let temporary = mkdtempSync(file('temp-'))
    cpSync(file('repository'), temporary, { recursive: true })
    readFileSync(path.join(temporary, '.git/HEAD'))

    expect(tracking.stop().files).toStrictEqual(
      [file('repository'), path.join(temporary, '.git/HEAD')].toSorted(),
    )
  })

  it('keeps a directory that cp merged into an input, and the copies it wrote not', () => {
    mkdirSync(file('source/deep'), { recursive: true })
    writeFileSync(file('source/deep/a.txt'), 'a')
    mkdirSync(file('destination/deep'), { recursive: true })
    writeFileSync(file('destination/deep/extra.json'), '{}')
    let tracking = trackFileInputs(accept)
    cpSync(file('source'), file('destination'), { recursive: true })
    readdirSync(file('destination/deep'))
    readFileSync(file('destination/deep/a.txt'))

    expect(tracking.stop()).toStrictEqual({
      files: [
        file('destination/deep'),
        file('source'),
        file('source/deep'),
        file('source/deep/a.txt'),
      ],
      modified: [file('destination/deep')],
    })
  })

  it('tells whether a path lies in a directory mkdtemp made, also by its real path', () => {
    mkdirSync(file('real'))
    symlinkSync(file('real'), file('link'))
    let tracking = trackFileInputs(accept)
    let before = tracking.temporary(file('real/temp-/a'))
    let temporary = mkdtempSync(file('link/temp-'))
    tracking.stop()

    expect(before).toBe(false)
    expect(
      [
        temporary,
        path.join(temporary, 'a/b.json'),
        path.join(realpathSync(temporary), 'a/b.json'),
        `${temporary}-beside`,
        file('real'),
      ].map(entry => tracking.temporary(entry)),
    ).toStrictEqual([true, true, true, false, false])
  })

  it('hands each path that the code changes to changed, but for a directory mkdtemp made and what lies in it', () => {
    mkdirSync(file('folder'))
    let changed: string[] = []
    let tracking = trackFileInputs(
      accept,
      () => {},
      written => {
        changed.push(written)
      },
    )
    let temporary = mkdtempSync(file('temp-'))
    writeFileSync(path.join(temporary, 'a.json'), '{}')
    writeFileSync(file('folder/a.json'), '{}')
    tracking.change(file('b.json'))
    tracking.write(file('c.json'))
    tracking.stop()

    let real = realpathSync(directory)

    expect([...new Set(changed)].toSorted()).toStrictEqual([
      path.join(real, 'b.json'),
      path.join(real, 'folder/a.json'),
    ])
  })

  it('leaves out a directory mkdtemp made by its real path too', () => {
    mkdirSync(file('real-parent'))
    symlinkSync(file('real-parent'), file('link-parent'))
    let tracking = trackFileInputs(() => true)
    let temporary = mkdtempSync(path.join(file('link-parent'), 'temp-'))
    readdirSync(realpathSync(temporary))
    readdirSync(temporary)

    expect(tracking.stop().files).toStrictEqual([])
  })

  it('tells whether the code wrote a path itself, also after it stopped', () => {
    let tracking = trackFileInputs(accept)
    let temporary = mkdtempSync(file('temp-'))
    writeFileSync(file('written.json'), '{}')
    tracking.stop()

    expect(
      [
        file('written.json'),
        temporary,
        realpathSync(temporary),
        path.join(temporary, 'helper.js'),
        file('other.js'),
      ].map(entry => tracking.owns(entry)),
    ).toStrictEqual([true, true, true, false, false])
  })

  it('counts a copy of a relative link that cp keeps as it is, which may lead elsewhere than the link it copies', () => {
    writeFileSync(file('limits.json'), '{}')
    mkdirSync(file('other'))
    writeFileSync(file('other/limits.json'), '{}')
    mkdirSync(file('source'))
    symlinkSync('../limits.json', file('source/link'))
    let tracking = trackFileInputs(accept)
    cpSync(file('source'), file('other/copy'), {
      verbatimSymlinks: true,
      recursive: true,
    })
    readFileSync(file('other/copy/link'))

    expect(tracking.stop().files).toStrictEqual([
      file('other/copy/link'),
      file('source'),
      file('source/link'),
    ])
  })

  it('takes a path the code wrote by the real path of its directory too, as require names a module', () => {
    mkdirSync(file('real'))
    symlinkSync(file('real'), file('link'))
    let tracking = trackFileInputs(() => true)
    writeFileSync(file('link/helper.js'), '')
    expect(() => {
      writeFileSync(file('missing/helper.js'), '')
    }).toThrow()
    let canonical = realpathSync(file('link/helper.js'))
    readFileSync(canonical)
    let made = path.join(mkdtempSync(file('link/temp-')), 'a/b')
    mkdirSync(made, { recursive: true })
    readdirSync(realpathSync(made))
    tracking.stop()

    expect(canonical).not.toBe(file('link/helper.js'))
    expect(
      [canonical, file('link/helper.js'), file('missing/helper.js')].map(
        entry => tracking.owns(entry),
      ),
    ).toStrictEqual([true, true, false])
    expect([...tracking.files]).toStrictEqual([])
  })

  it('keeps a written path below a root that is missing, as a drive on Windows may be', async () => {
    vi.resetModules()
    vi.doMock(import('node:fs'), async importOriginal => ({
      ...(await importOriginal()),
      realpathSync: vi.fn().mockImplementation(() => {
        throw new Error('missing')
      }) as never,
    }))
    let fresh = await import('../../../adapters/shared/track-file-inputs')
    vi.doUnmock('node:fs')
    let tracking = fresh.trackFileInputs(() => true)
    tracking.write(path.resolve('/gone/a.txt'))
    tracking.stop()

    expect(tracking.owns(path.resolve('/gone/a.txt'))).toBe(true)
  })

  it.each(['isAbsolute', 'resolve'] as const)(
    'asks the operating system for the real path once code replaced path.%s, which realpathSync calls',
    async name => {
      let native = vi.fn(realpathSync.native)
      let findRealPath = Object.assign(vi.fn(realpathSync), { native })
      vi.resetModules()
      vi.doMock(import('node:fs'), async importOriginal => ({
        ...(await importOriginal()),
        realpathSync: findRealPath as never,
      }))
      let fresh = await import('../../../adapters/shared/track-file-inputs')
      vi.doUnmock('node:fs')
      let tracking = fresh.trackFileInputs(accept)
      tracking.write(file('a.txt'))
      let before = [findRealPath.mock.calls.length, native.mock.calls.length]
      vi.spyOn(path, name)
      tracking.write(file('b.txt'))
      let after = [findRealPath.mock.calls.length, native.mock.calls.length]
      vi.restoreAllMocks()
      tracking.stop()

      expect(before).toStrictEqual([1, 0])
      expect(after).toStrictEqual([1, 1])
    },
  )

  it('names a changed file in the root of the file system as it is', () => {
    let changed = vi.fn<(file: string) => void>()
    let tracking = trackFileInputs(accept, undefined, changed)
    tracking.change(path.resolve('/mootant.txt'))
    tracking.stop()

    expect(changed).toHaveBeenCalledExactlyOnceWith(
      path.resolve('/mootant.txt'),
    )
  })

  it('marks a path read before the code wrote it or its directory', () => {
    mkdirSync(file('folder'))
    let tracking = trackFileInputs(accept)
    existsSync(file('folder'))
    existsSync(file('changed.json'))
    existsSync(file('kept.json'))
    writeFileSync(file('changed.json'), '{}')
    writeFileSync(path.join(file('folder'), 'new.json'), '{}')

    expect(tracking.stop()).toStrictEqual({
      files: [file('changed.json'), file('folder'), file('kept.json')],
      modified: [file('changed.json'), file('folder')],
    })
  })

  it('counts a directory read after the code wrote a file in it', () => {
    mkdirSync(file('folder'))
    let tracking = trackFileInputs(accept)
    writeFileSync(file('folder/new.json'), '{}')
    readdirSync(file('folder'))

    expect(tracking.stop()).toStrictEqual({
      modified: [file('folder')],
      files: [file('folder')],
    })
  })

  it('marks a directory changed by a write the filter would not accept', () => {
    mkdirSync(file('folder'))
    let tracking = trackFileInputs(read => read === file('folder'))
    existsSync(file('folder'))
    writeFileSync(file('folder/new.json'), '{}')

    expect(tracking.stop()).toStrictEqual({
      modified: [file('folder')],
      files: [file('folder')],
    })
  })

  it('calls no function code replaced after this module loaded', () => {
    let written = file('written.json')
    let tracking = trackFileInputs(accept)
    let spies = [
      vi.spyOn(path, 'isAbsolute'),
      vi.spyOn(path, 'normalize'),
      vi.spyOn(path, 'basename'),
      vi.spyOn(path, 'dirname'),
      vi.spyOn(path, 'resolve'),
      vi.spyOn(path, 'join'),
    ]
    writeFileSync(written, '{}')
    let calls = spies.map(spy => spy.mock.calls.length)
    vi.restoreAllMocks()
    tracking.stop()

    expect(calls).toStrictEqual([0, 0, 0, 0, 0, 0])
    expect(tracking.owns(written)).toBe(true)
  })

  it('hands a path to added when it first counts, not again and not one the code wrote, and lists what was read while it goes on', () => {
    writeFileSync(file('a.json'), '')
    let added: string[] = []
    let tracking = trackFileInputs(accept, read => {
      added.push(read)
    })
    readFileSync(file('a.json'))
    readFileSync(file('a.json'))
    writeFileSync(file('own.json'), '{}')
    readFileSync(file('own.json'))
    existsSync(path.join(tmpdir(), 'mootant-outside-the-filter.json'))
    let listed = tracking.list()
    existsSync(file('later.json'))
    writeFileSync(file('a.json'), '{}')

    expect(listed).toStrictEqual({ files: [file('a.json')], modified: [] })
    expect(tracking.stop()).toStrictEqual({
      files: [file('a.json'), file('later.json')],
      modified: [file('a.json')],
    })
    expect(added).toStrictEqual([file('a.json'), file('later.json')])
  })

  it('stops counting after stop', () => {
    let tracking = trackFileInputs(accept)
    existsSync(file('before.json'))
    tracking.stop()
    existsSync(file('after.json'))

    expect([...tracking.files]).toStrictEqual([file('before.json')])
  })
})
