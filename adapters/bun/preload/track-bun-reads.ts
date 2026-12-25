/* Cspell:words mmap */

import type { BunTestApi } from 'bun:test'
import type { BunApi } from 'bun'

import path from 'node:path'
import fs from 'node:fs'

import type { InputTracking } from '../../shared/types/input-tracking'

import { walkDirectories } from '../../shared/walk-directories'
import { getGlobWalk } from '../../shared/get-glob-walk'
import { callThen } from '../../shared/call-then'
import { replaceMethod } from './replace-method'
import { getNamedFile } from './get-named-file'
import { replaceClass } from './replace-class'

/**
 * Methods of a file of Bun that read it.
 */
const READERS = [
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
]

/**
 * Methods of a file of Bun that remove it or write it as a whole.
 */
const REPLACERS = ['delete', 'unlink', 'write']

/**
 * Segment of a glob pattern that starts with a dot, which has Bun look into
 * folders whose names do, but for `.` and `..`.
 */
const HIDDEN_SEGMENT = /(?:^|\/)\.(?!\.?(?:\/|$))/u

/**
 * What stands around the path in a name that SQLite takes as a URI.
 */
const URI_PARTS = /^file:(?:\/\/)?|[#?].*$/gu

/**
 * Files that SQLite keeps beside a database, by what their names add.
 */
const DATABASE_FILES = ['', '-wal', '-journal']

/**
 * Functions of `node:fs` as this module loads, which report no read.
 */
let original = { ...fs }

/**
 * `path.resolve` as this module loads, since a test may replace it.
 */
let resolvePath = path.resolve

/**
 * `path.dirname` as this module loads.
 */
let getDirectory = path.dirname

/**
 * `queueMicrotask` as this module loads.
 */
let defer = queueMicrotask

/**
 * What Bun gives the preload.
 */
interface BunModules {
  /**
   * Function that makes the object with the matchers.
   */
  expect: BunTestApi['expect']

  /**
   * Loads a module of Bun or Node.
   */
  load(name: string): unknown

  /**
   * The object `Bun`.
   */
  bun: BunApi
}

/**
 * Receivers of the paths that the code reads and changes, with the test of
 * whether a path lies in a directory of the code's own.
 */
type Inputs = Pick<InputTracking, 'temporary' | 'change' | 'write' | 'read'>

/**
 * Observer of a call, which gets its arguments and what it is called on, and
 * may give a function to run once the call succeeded.
 */
type Observer = (parameters: unknown[], self: unknown) => unknown

/**
 * Has the tracking of what the code reads take in what it reads past `node:fs`:
 * single files (`trackFiles`), folders (`trackFolders`) and databases
 * (`trackDatabases`), with what it changes there. What some calls read cannot
 * be told, so the first of them is (`trackUnknown`). The named exports of the
 * changed built-in modules follow once `wrapSpawners` updates them.
 *
 * @param modules - What Bun gives the preload.
 * @param inputs - Tracking of what the code reads.
 * @param tell - Called once when the code reads what cannot be told.
 */
export function trackBunReads(
  modules: BunModules,
  inputs: Inputs,
  tell: () => void,
): void {
  trackFiles(modules, inputs)
  trackFolders(modules.bun, inputs)
  trackDatabases(modules, inputs)
  trackUnknown(modules, tell)
}

/**
 * Takes in the files that the code reads and changes through `Bun.file` and its
 * methods, `Bun.write`, `Bun.mmap`, `Bun.Image`, `Bun.Archive`, `Bun.build`,
 * `fetch` of a `file:` URL and file snapshots, each before the call; those that
 * a call gives another content as a whole are the code's own once it succeeded.
 * A writer overwrites a file that is there from its start and keeps the rest,
 * and the memory of `Bun.mmap` may change the file at any later time. As a file
 * of Bun may go to code that reads it on its own, such as a response, one that
 * exists counts soon after `Bun.file` names it, unless the code replaces it at
 * once; a device such as `/dev/null` never does.
 *
 * @param modules - What Bun gives the preload.
 * @param modules.expect - Function that makes the object with the matchers.
 * @param modules.bun - The object `Bun`.
 * @param inputs - Tracking of what the code reads.
 */
function trackFiles({ expect, bun }: BunModules, inputs: Inputs): void {
  /**
   * Files that the code named just now, with no other call for them yet.
   */
  let named = new Set<string>()

  /**
   * Takes in a file that the code reads.
   *
   * @param given - What names it.
   */
  function read(given: unknown): void {
    let file = getNamedFile(given)
    if (file !== null) {
      inputs.read(file)
    }
  }

  /**
   * Takes in a file that the code changes, or lets it change.
   *
   * @param given - What names it.
   */
  function change(given: unknown): void {
    let file = getNamedFile(given)
    if (file !== null) {
      inputs.change(file)
    }
  }

  /**
   * Takes in a file that the code writes or removes, with the missing folders
   * above it, which Bun makes for one that it writes. Another run may find
   * something in these, so they become the code's own only in a directory that
   * is.
   *
   * @param given - What names it.
   * @returns What to run once the call succeeded.
   */
  function replace(given: unknown): () => void {
    let files: string[] = []
    let above = getNamedFile(given)
    while (above !== null) {
      files.push(above)
      let folder = getDirectory(above)
      above = folder === above || original.existsSync(folder) ? null : folder
    }
    for (let file of files) {
      named.delete(file)
      inputs.change(file)
    }
    let own = files.filter(
      (file, index) => index === 0 || inputs.temporary(file),
    )
    return () => {
      for (let file of own) {
        inputs.write(file)
      }
    }
  }

  let blob = Object.getPrototypeOf(bun.file('')) as object
  for (let name of READERS) {
    observe(blob, name, (_parameters, self) => {
      read(self)
    })
  }
  for (let name of REPLACERS) {
    observe(blob, name, (_parameters, self) => replace(self))
  }
  observe(blob, 'writer', (_parameters, self) => {
    let file = getNamedFile(self)
    if (file !== null && isVacant(file, inputs)) {
      return replace(self)
    }
    change(self)
    return null
  })
  observe(bun, 'file', ([given]) => {
    let file = getNamedFile(given)
    let entry =
      file === null ? null : original.statSync(file, { throwIfNoEntry: false })
    if (entry?.isFile() === true) {
      named.add(file!)
      defer(() => {
        if (named.delete(file!)) {
          inputs.read(file!)
        }
      })
    }
  })
  /**
   * A class of Bun, as far as its methods matter.
   */
  interface Class {
    /**
     * Object with the methods of its instances.
     */
    prototype: object
  }

  let { Archive, Image } = bun as Partial<Record<string, Class>> & BunApi
  for (let target of [bun, Archive, Image?.prototype]) {
    observe(target, 'write', ([given]) => replace(given))
  }
  observe(Archive?.prototype, 'extract', ([given]) => {
    change(given)
  })
  observe(bun, 'build', ([given]) => {
    change((given as { outdir?: unknown }).outdir)
  })
  observe(bun, 'mmap', ([given]) => {
    read(given)
    change(given)
  })
  observeClass(bun, ['Image'], ([given]) => {
    if (typeof given === 'string' && !given.startsWith('data:')) {
      read(given)
    }
  })
  observe(globalThis, 'fetch', ([given]) => {
    let { url = given } = given as { url?: unknown }
    let target = String(url)
    if (target.startsWith('file:')) {
      read({ href: target })
    }
  })
  let matchers = Object.getPrototypeOf(expect(null)) as object
  observe(matchers, 'toMatchFileSnapshot', ([given]) => {
    read(resolvePath(getDirectory(bun.main), String(given)))
  })
}

/**
 * Takes in the folders that `Bun.Glob` and `Bun.FileSystemRouter` read. A scan
 * of `Bun.Glob` reads them from the fixed part of its pattern on, but those
 * whose names start with a dot only when it asks for them.
 *
 * @param bun - The object `Bun`.
 * @param inputs - Tracking of what the code reads.
 */
function trackFolders(bun: BunApi, inputs: Inputs): void {
  let patterns = new WeakMap<object, string>()
  replaceClass(bun, ['Glob'], (make, parameters) => {
    let glob = make(...parameters)
    patterns.set(glob, String(parameters[0]))
    return glob
  })
  for (let name of ['scan', 'scanSync']) {
    observe(bun.Glob.prototype, name, ([given], glob) => {
      let {
        followSymlinks = false,
        dot = false,
        cwd,
      } = (typeof given === 'string' ? { cwd: given } : (given ?? {})) as {
        followSymlinks?: boolean
        cwd?: string | null
        dot?: boolean
      }
      let pattern = patterns.get(glob as object) ?? '**'
      let { directory, depth } = getGlobWalk(pattern, resolvePath(cwd ?? ''))
      let folders = walkDirectories(directory, original, {
        hidden: dot || HIDDEN_SEGMENT.test(pattern),
        follow: followSymlinks,
        depth,
      })
      for (let folder of folders) {
        inputs.read(folder)
      }
    })
  }
  observeClass(bun, ['FileSystemRouter'], ([given]) => {
    let { dir } = given as { dir: string }
    let folders = walkDirectories(resolvePath(dir), original, {
      hidden: false,
      follow: true,
    })
    for (let folder of folders) {
      inputs.read(folder)
    }
  })
}

/**
 * Takes in the files of the SQLite databases that the code opens with
 * `bun:sqlite`, which `Bun.SQL` opens too, and `node:sqlite`, as read, also
 * those that are missing, as another run may find them there; in a directory of
 * the code's own these are ones that it makes. The code may change any of them
 * at a later time, also when it only wants to read.
 *
 * @param modules - What Bun gives the preload.
 * @param modules.load - Loads a module of Bun or Node.
 * @param inputs - Tracking of what the code reads.
 */
function trackDatabases({ load }: BunModules, inputs: Inputs): void {
  /**
   * Takes in the files of a database.
   *
   * @param parameters - Arguments of the call that opens it, its name first.
   * @returns What to run once it is open.
   */
  function open([given]: unknown[]): () => void {
    let name = getDatabaseName(given)
    let files =
      name === null ? [] : DATABASE_FILES.map(end => resolvePath(name + end))
    let made: string[] = []
    for (let file of files) {
      if (isVacant(file, inputs)) {
        made.push(file)
      } else {
        inputs.read(file)
      }
      inputs.change(file)
    }
    return () => {
      for (let file of made) {
        inputs.write(file)
      }
    }
  }

  let sqlite = load('bun:sqlite') as { Database: object }
  observe(sqlite.Database, 'open', open)
  observeClass(sqlite, ['Database', 'default'], open)
  observeClass(
    load('node:sqlite') as object,
    ['DatabaseSync', 'Database'],
    open,
  )
}

/**
 * Tells of the first call that reads what cannot be told: of `Bun.build`, of a
 * server that gives the files of a folder, and of a library that `bun:ffi`
 * opens or compiles. One is enough, as each record gives a test of a dry run
 * more time.
 *
 * @param modules - What Bun gives the preload.
 * @param modules.load - Loads a module of Bun or Node.
 * @param modules.bun - The object `Bun`.
 * @param tell - Called once.
 */
function trackUnknown({ load, bun }: BunModules, tell: () => void): void {
  let told = false

  /**
   * Tells of a call, unless one was told of.
   */
  function tellOnce(): void {
    if (!told) {
      told = true
      tell()
    }
  }

  observe(bun, 'serve', ([given]) => {
    if (servesFolder(given as Parameters<typeof servesFolder>[0])) {
      tellOnce()
    }
  })
  observe(bun, 'build', tellOnce)
  let ffi = load('bun:ffi') as object
  observe(ffi, 'dlopen', tellOnce)
  observe(ffi, 'cc', tellOnce)
}

/**
 * Tells whether a server gives the files of a folder: by a route, or by one
 * method of a route.
 *
 * @param options - What the code starts the server with.
 * @param options.routes - Its routes by path.
 * @param options.static - An older name of these.
 * @returns Whether one of them names a folder.
 */
function servesFolder(options: { routes?: object; static?: object }): boolean {
  /**
   * What the server does for a path or for one method of it, as far as it tells
   * of a folder.
   */
  type Route = { dir?: unknown } | null
  let routes = Object.values(options.routes ?? options.static ?? {}) as Route[]
  return routes.some(route =>
    [route, ...(Object.values(route ?? {}) as Route[])].some(
      entry => entry?.dir !== undefined,
    ),
  )
}

/**
 * Has an observer see each call of a method, if there is such a method: a later
 * Bun may lack one.
 *
 * @param target - Object with the method, or undefined without it.
 * @param name - Key of the method.
 * @param note - Observer, called first.
 */
function observe(
  target: undefined | object,
  name: string,
  note: Observer,
): void {
  if (target !== undefined && Reflect.has(target, name)) {
    replaceMethod(target, name, (call, parameters, self) => {
      let after = ask(() => note(parameters, self))
      return after === null ?
          call(...parameters)
        : callThen(() => call(...parameters), [], after)
    })
  }
}

/**
 * Finds the path of the database that code opens.
 *
 * @param given - What names it: a path, a URI of SQLite or a URL.
 * @returns The path, or null for a database that has no file, or one whose
 *   bytes the code gives.
 */
function getDatabaseName(given: unknown): string | null {
  let { href = given } = (given ?? {}) as { href?: unknown }
  if (typeof href !== 'string') {
    return null
  }
  let name = href.trim()
  if (name.startsWith('file:')) {
    name = decodeURIComponent(name.replaceAll(URI_PARTS, ''))
  }
  return name === '' || name === ':memory:' ? null : name
}

/**
 * Has an observer see each instance that the code makes of a class, if there is
 * such a class.
 *
 * @param target - Object with the class.
 * @param names - Keys of the class.
 * @param note - Observer, called first with the arguments, which may give a
 *   function to run once the instance is made.
 */
function observeClass(
  target: object,
  names: [string, ...string[]],
  note: (parameters: unknown[]) => unknown,
): void {
  if (Reflect.has(target, names[0])) {
    replaceClass(target, names, (make, parameters) => {
      let after = ask(() => note(parameters))
      let made = make(...parameters)
      after?.()
      return made
    })
  }
}

/**
 * Has an observer take in a call before it runs. What the observer throws never
 * reaches the code.
 *
 * @param note - Calls the observer.
 * @returns What to run once the call succeeded, or null for nothing.
 */
function ask(note: () => unknown): (() => void) | null {
  try {
    let after = note()
    return typeof after === 'function' ? (after as () => void) : null
  } catch {
    return null
  }
}

/**
 * Tells whether nothing is at a path in a directory that the code made under a
 * name of its own, so that no other run finds anything there either.
 *
 * @param file - Absolute path.
 * @param inputs - Tracking of what the code reads.
 * @returns Whether only the code can make something there.
 */
function isVacant(file: string, inputs: Inputs): boolean {
  return inputs.temporary(file) && !original.existsSync(file)
}
