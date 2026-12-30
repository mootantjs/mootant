import type { Dirent } from 'node:fs'

import { AsyncLocalStorage } from 'node:async_hooks'
import { syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

import { walkDirectories } from './walk-directories'
import { expandBraces } from './expand-braces'
import { getGlobWalk } from './get-glob-walk'
import { callThen } from './call-then'

/**
 * Functions of `node:fs` that read a path given first, each with its `Sync`
 * variant and the one of `fs/promises` where they exist, and `loadEnvFile` of
 * `process`; `glob`, of Node 22 and later, reads the directories its patterns
 * walk.
 */
const READERS = new Set([
  'createReadStream',
  'loadEnvFile',
  'openAsBlob',
  'readFile',
  'readdir',
  'opendir',
  'access',
  'exists',
  'lstat',
  'glob',
  'stat',
])

/**
 * Functions of `node:fs` that open a path given first by flags, with their
 * `Sync` and `fs/promises` variants, each with the flags it uses when the call
 * gives none.
 */
const OPENERS: Record<string, string> = {
  createWriteStream: 'w',
  appendFile: 'a',
  writeFile: 'w',
  open: 'r',
}

/**
 * Other functions of `node:fs` that change the paths at the given arguments,
 * with their `Sync` and `fs/promises` variants; `mkdir` changes only the
 * directories it creates.
 */
const WRITERS: Record<string, number[]> = {
  rename: [0, 1],
  truncate: [0],
  copyFile: [1],
  symlink: [1],
  lutimes: [0],
  lchmod: [0],
  lchown: [0],
  unlink: [0],
  utimes: [0],
  chmod: [0],
  chown: [0],
  rmdir: [0],
  mkdir: [0],
  link: [1],
  rm: [0],
  cp: [1],
}

/**
 * Functions of `node:fs` whose success always tells whether something is at the
 * path they change: a link wants it missing, while `truncate` and new times or
 * rights want it there.
 */
const TELLERS = new Set([
  'truncate',
  'lutimes',
  'symlink',
  'lchmod',
  'lchown',
  'utimes',
  'chmod',
  'chown',
  'link',
])

/**
 * Functions of `node:fs` that read the path at the first argument besides the
 * paths they change: the source of a copy, a move or a hard link, and the
 * target of a symbolic link, relative to the link's directory.
 */
const SOURCES = new Set(['copyFile', 'symlink', 'rename', 'link'])

/**
 * Functions of `node:fs` that make a directory under a name they choose, with
 * their `Sync` and `fs/promises` variants; the directory is known only from
 * what they give back.
 */
const CREATORS = new Set(['mkdtempDisposable', 'mkdtemp'])

/**
 * Functions of `node:fs` whose asynchronous forms may go on calling functions
 * of `node:fs` after they return, as Node writes their walk in JavaScript; the
 * calls of that walk report nothing, as what it reads and changes is reported
 * apart, and the callback of the callback form runs outside it.
 */
const WALKERS = new Set(['rmdir', 'glob', 'cp', 'rm'])

/**
 * Directories a recursive copy of a directory does not walk into for the files
 * it reads.
 */
const SKIPPED = new Set(['.git'])

/**
 * Directories a recursive copy with a `filter` does not walk into either: the
 * walk cannot ask the filter, which often leaves installed packages out, and a
 * copy of a project that does would read every one of them.
 */
const FILTERED_SKIPPED = new Set([...SKIPPED, 'node_modules'])

/**
 * Bits of the numeric flags of `open`.
 */
const { O_WRONLY, O_CREAT, O_TRUNC, O_RDWR, O_EXCL } = fs.constants

/**
 * Bit of the mode of `copyFile` that makes it fail when a file is there.
 */
const { COPYFILE_EXCL } = fs.constants

/**
 * Bits by the letters that stand for them in the flags of `open`.
 */
const FLAG_BITS: Partial<Record<string, number>> = {
  w: O_WRONLY | O_CREAT | O_TRUNC,
  a: O_WRONLY | O_CREAT,
  '+': O_RDWR,
  x: O_EXCL,
}

/**
 * Bits that let a call change the file.
 */
const CHANGE_BITS = O_WRONLY | O_RDWR | O_CREAT | O_TRUNC

/**
 * Functions that ignore their path when their options give a descriptor (`fd`).
 */
const STREAMS = new Set(['createWriteStream', 'createReadStream'])

/**
 * Global slot of the tracking state of the process.
 */
const SLOT = Symbol.for('mootant.file-reads')

/**
 * `Object.hasOwn` as this module loads, since the code it watches may replace
 * it.
 */
let { hasOwn } = Object

/**
 * `Reflect.apply` as this module loads.
 */
let { apply } = Reflect

/**
 * `path.resolve` as this module loads: code it watches may replace it, as a
 * test's `jest.spyOn(path, ...)` does, and must not see the calls made here.
 */
let resolvePath = path.resolve

/**
 * `path.dirname` as this module loads.
 */
let getDirectory = path.dirname

/**
 * `path.join` as this module loads.
 */
let joinPaths = path.join

/**
 * `fileURLToPath` as this module loads.
 */
let readFileUrl = fileURLToPath

/**
 * Receiver of the paths a test process reads and writes.
 */
export interface FileAccessReceiver {
  /**
   * Tells whether an absolute path lies in a directory that `create` got, where
   * nothing is but what the code makes.
   */
  temporary(file: string): boolean

  /**
   * Receives the absolute path of a directory made under a name of its own, as
   * `mkdtemp` makes one.
   */
  create(directory: string): void

  /**
   * Receives the absolute path of a file or directory that a call is about to
   * change, or to open in a way that lets the code change it later, whether the
   * call then succeeds or not.
   */
  change(file: string): void

  /**
   * Receives the absolute path of a file or directory that a call made, moved,
   * removed or gave another content as a whole, once it did, but not of one
   * that the call would have kept if it had been there, be it by failing,
   * unless it lies in a directory that `create` got.
   */
  write(file: string): void

  /**
   * Receives the absolute path of a file or directory read, whether it exists
   * or not.
   */
  read(file: string): void
}

/**
 * Tracking state of a test process.
 */
interface FileSlot {
  /**
   * Functions of `node:fs` as Node made them, which report nothing.
   */
  original: Pick<
    typeof fs,
    'realpathSync' | 'readdirSync' | 'existsSync' | 'statSync'
  >

  /**
   * Whether the asynchronous work of a wrapped `glob` or `cp` runs, whose own
   * calls of `node:fs` report nothing, as what it reads and changes is reported
   * apart.
   */
  walking: AsyncLocalStorage<boolean>

  /**
   * Receiver of the paths, or null while nothing records.
   */
  receiver: FileAccessReceiver | null

  /**
   * Whether a wrapper runs its function, whose own calls of `node:fs`, such as
   * those of `cpSync`, report nothing.
   */
  inside: boolean
}

/**
 * Paths a call of a function of `node:fs` reads and changes.
 */
interface FileAccess {
  /**
   * Absolute paths it changes, or opens in a way that lets the code change
   * them.
   */
  changed: string[]

  /**
   * Absolute paths at which nothing of what was there could stay once it
   * succeeds.
   */
  written: string[]

  /**
   * Absolute paths it reads.
   */
  read: string[]
}

/**
 * Function that reads or changes files.
 */
interface FileFunction {
  /**
   * The function as Node made it.
   */
  original(...parameters: unknown[]): unknown

  /**
   * Whether a function given last is its callback.
   */
  hasCallback: boolean

  /**
   * Its name, such as `readFileSync`.
   */
  name: string
}

/**
 * Makes `node:fs` report the paths code reads and changes through it: replaces
 * the functions that read a path (`readFile`, `readdir`, `opendir`, `stat`,
 * `lstat`, `access`, `exists`, `openAsBlob` and `createReadStream`, in their
 * callback, `Sync` and `fs/promises` forms), those that open one by flags and
 * those that change one (create, remove, move, copy or link it, or its times
 * and rights) with wrappers, once per process, and updates the named exports of
 * the ESM modules `node:fs` and `node:fs/promises` to them. `loadEnvFile` of
 * `process`, which reads past them, gets a wrapper too. A path read or changed
 * is reported before the call, so a missing file and a call that fails count
 * too; a path is written once the call succeeded, and only when nothing of what
 * was there could stay or was needed: `w` empties a file or makes one, but
 * `r+`, an append, a recursive `mkdir` and new times or rights keep what was
 * there, `truncate` cuts only a file that is there, and a call that wants the
 * path missing, such as `wx`, `COPYFILE_EXCL`, `mkdir` or a link, fails when
 * something is there. None of these writes a missing path either, as another
 * run may find something there, but in a directory that `mkdtemp` made. A call
 * that fails by whether something is at the path reads it too, as its outcome
 * tells that: one that wants the path missing, or one that wants it there, such
 * as `truncate`, new times and rights or an open that makes no file; but only
 * an open reads a missing path in such a directory. Flags with which a call can
 * read what was in the file, such as `a+`, read it. The source of a copy, a
 * move or a link is read, and so is every file and directory in a directory
 * `cp` copies, outside `.git`, and outside `node_modules` too with a `filter`;
 * it writes the copies of the files unless a `filter`, `force: false` or
 * `verbatimSymlinks` may make a copy other than its source (`getCopyAccess`),
 * and `mkdir` changes only the directories that did not exist. `mkdtemp` and
 * `mkdtempDisposable` create the directory they made once they give it. A
 * recursive `readdir` or `opendir` reads the directory and every directory in
 * it, each listed by its own names, so adding a file anywhere in the tree
 * changes what was read; `readdir` also reads the directories behind the links
 * it follows. `glob` reads the same of the directory where each pattern's fixed
 * part ends. Calls of `node:fs` that a wrapped function makes while it runs
 * report nothing, and neither do those of the asynchronous work of `glob`,
 * `cp`, `rm` and `rmdir`, but those of their callbacks do. Descriptors and file
 * handles are not paths and are not reported, nor is the path that a stream
 * over a descriptor is given, which it never opens.
 *
 * @param receiver - Receives the paths while it is the current receiver; the
 *   next call replaces it, and null stops recording.
 */
export function trackFileReads(receiver: FileAccessReceiver | null): void {
  let global = globalThis as { [SLOT]?: FileSlot }
  let slot = global[SLOT]
  if (slot === undefined) {
    slot = {
      original: {
        realpathSync: fs.realpathSync,
        readdirSync: fs.readdirSync,
        existsSync: fs.existsSync,
        statSync: fs.statSync,
      },
      walking: new AsyncLocalStorage(),
      receiver: null,
      inside: false,
    }
    global[SLOT] = slot
    let names = [
      ...Object.keys(OPENERS),
      ...Object.keys(WRITERS),
      ...CREATORS,
      ...READERS,
    ].flatMap(name => [name, `${name}Sync`])
    for (let target of [fs, fs.promises, process]) {
      for (let name of names) {
        let original = Reflect.get(target, name) as
          FileFunction['original'] | undefined
        if (original !== undefined) {
          let hasCallback = target === fs && !name.endsWith('Sync')
          Reflect.set(target, name, wrap({ hasCallback, original, name }, slot))
        }
      }
    }
    syncBuiltinESMExports()
  }
  slot.receiver = receiver
}

/**
 * Wraps a function of `node:fs` so it reports its paths to the current receiver
 * before it runs, and those it wrote once it succeeded.
 *
 * @param target - Function to wrap.
 * @param target.hasCallback - Whether a function given last is its callback.
 * @param target.original - The function as Node made it.
 * @param target.name - Its name, such as `readFileSync`.
 * @param slot - Tracking state of the process.
 * @returns Wrapper with the properties of the function, such as its
 *   `util.promisify.custom`.
 */
function wrap(
  { hasCallback, original, name }: FileFunction,
  slot: FileSlot,
): (...parameters: unknown[]) => unknown {
  let base = name.replace(/Sync$/u, '')
  /**
   * Reports the paths, then calls the function.
   *
   * @param parameters - Arguments of the call.
   * @returns What the function returns.
   */
  function wrapper(this: unknown, ...parameters: unknown[]): unknown {
    if (slot.inside || slot.walking.getStore() === true) {
      return original.apply(this, parameters)
    }
    let current = slot.receiver
    let after: ((value: unknown) => void) | null = null
    if (current !== null) {
      let receiver = current
      /**
       * Reporting never reaches the code it watches: a relative path has no
       * absolute form once its working directory is gone, and the call
       * decides.
       */
      try {
        if (CREATORS.has(base)) {
          after = value => {
            let given = (value as { path?: unknown }).path ?? value
            let folder = resolvePath(
              Buffer.isBuffer(given) ? given.toString() : String(given),
            )
            receiver.create(folder)
          }
        } else {
          let { changed, written, read } = getAccess(base, parameters, slot)
          for (let file of read) {
            receiver.read(file)
          }
          for (let file of changed) {
            receiver.change(file)
          }
          if (written.length > 0) {
            after = () => {
              for (let file of written) {
                receiver.write(file)
              }
            }
          }
        }
      } catch {}
    }
    /**
     * Calls the function, reporting what `after` lists once it succeeded.
     *
     * @param values - Arguments of the call.
     * @returns What the function returns.
     */
    let call = (values: unknown[]): unknown => {
      if (after === null) {
        return original.apply(this, values)
      }
      return hasCallback ?
          callThen((...given) => original.apply(this, given), values, after)
        : callThen(() => original.apply(this, values), [], after)
    }
    slot.inside = true
    try {
      if (!WALKERS.has(name)) {
        return call(parameters)
      }
      let values = leaveWalk(parameters, slot)
      let result = slot.walking.run(true, () => call(values))
      return name === 'glob' ? guardIterator(result, slot) : result
    } finally {
      slot.inside = false
    }
  }
  Object.defineProperties(wrapper, Object.getOwnPropertyDescriptors(original))
  return wrapper
}

/**
 * Lists a path a copy reads: a file, or a directory with every file and
 * directory in it, outside the skipped directories; links in it are listed, and
 * followed when the copy does (`dereference`), each link once, however many
 * paths lead to it, so that a loop of links ends.
 *
 * @param file - Absolute path of the source.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @param options - Options of the copy.
 * @returns Absolute paths, the source first, and which of them are directories.
 */
function walk(
  file: string,
  slot: FileSlot,
  options: { dereference?: unknown; filter?: unknown },
): { folders: Set<string>; read: string[] } {
  let skipped = options.filter === undefined ? SKIPPED : FILTERED_SKIPPED
  let { realpathSync, readdirSync, statSync } = slot.original
  let read = [file]
  let directories = [file]
  let folders = new Set<string>()
  let links = new Set<string>()

  /**
   * Tells whether a link leads to a directory and was not entered yet, by its
   * own real place.
   *
   * @param directory - Absolute path of the directory that holds it.
   * @param name - What the directory calls it.
   * @returns Whether to enter it.
   */
  function isNewLink(directory: string, name: string): boolean {
    try {
      let link = joinPaths(realpathSync(directory), name)
      let isNew = !links.has(link) && statSync(link).isDirectory()
      links.add(link)
      return isNew
    } catch {
      return false
    }
  }

  while (directories.length > 0) {
    let directory = directories.shift()!
    let entries: Dirent[] = []
    try {
      entries = readdirSync(directory, { withFileTypes: true })
      folders.add(directory)
    } catch {}
    for (let entry of entries) {
      if (!skipped.has(entry.name)) {
        let child = joinPaths(directory, entry.name)
        let isFollowed = options.dereference === true && entry.isSymbolicLink()
        read.push(child)
        if (
          entry.isDirectory() ||
          (isFollowed && isNewLink(directory, entry.name))
        ) {
          directories.push(child)
        }
      }
    }
  }
  return { folders, read }
}

/**
 * Finds the paths a call of a function of `node:fs` reads and changes.
 *
 * @param base - Name of the function without `Sync`, such as `readFile`.
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Paths read and changed, absolute.
 */
function getAccess(
  base: string,
  parameters: unknown[],
  slot: FileSlot,
): FileAccess {
  if (STREAMS.has(base)) {
    let options = parameters[1] as { fd?: unknown } | undefined | null
    if ((options?.fd ?? null) !== null) {
      return { changed: [], written: [], read: [] }
    }
  }
  if (hasOwn(OPENERS, base)) {
    return getOpenAccess(base, parameters, slot)
  }
  if (READERS.has(base)) {
    let read =
      base === 'glob' ?
        listGlobReads(parameters, slot)
      : listReads(base, parameters, slot)
    return { changed: [], written: [], read }
  }
  let changed = listChanges(base, parameters, slot)
  if (base === 'cp') {
    return { ...getCopyAccess(parameters, slot), changed }
  }
  let isTelling = tellsPresence(base, parameters)
  let read = listSourceReads(base, parameters)
  let target = isTelling ? toPath(parameters[WRITERS[base]![0]!]) : null
  if (target !== null && !isVacant(target, slot)) {
    read.push(target)
  }
  return {
    written:
      isTelling || base === 'mkdir' ?
        changed.filter(file => isVacant(file, slot))
      : changed,
    changed,
    read,
  }
}

/**
 * Finds what a call of `cp` reads, its source with every file and directory in
 * it, and what it writes once it succeeds: each of them under the destination,
 * but a directory only where nothing is in a directory of the code's own, as
 * the copy merges into one that is there and whose other entries stay inputs.
 * It writes none with a `filter`, with `force: false`, which keeps a file that
 * is there, or with `verbatimSymlinks`, which keeps a relative link as it is,
 * so a copy of it may lead elsewhere than the link it copies: what such a call
 * may make other than its source stays an input. With `errorOnExist` besides
 * `force: false` it reads each path under the destination too, as it fails when
 * a file is there.
 *
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Absolute paths, taken before the call.
 */
function getCopyAccess(
  parameters: unknown[],
  slot: FileSlot,
): Omit<FileAccess, 'changed'> {
  let source = toPath(parameters[0])
  if (source === null) {
    return { written: [], read: [] }
  }
  let destination = toPath(parameters[1])
  let options = (parameters[2] ?? {}) as {
    verbatimSymlinks?: unknown
    errorOnExist?: unknown
    dereference?: unknown
    filter?: unknown
    force?: unknown
  }
  let { folders, read } = walk(source, slot, options)
  if (destination === null) {
    return { written: [], read }
  }
  let copies = read.map(file => `${destination}${file.slice(source.length)}`)
  if (options.force === false && options.errorOnExist === true) {
    for (let copy of copies) {
      if (!isVacant(copy, slot)) {
        read.push(copy)
      }
    }
  }
  if (
    options.filter !== undefined ||
    options.force === false ||
    options.verbatimSymlinks === true
  ) {
    return { written: [], read }
  }
  let written = copies.filter(
    (copy, index) => !folders.has(read[index]!) || isVacant(copy, slot),
  )
  return { written, read }
}

/**
 * Lists the directories a call of `glob` reads: those each pattern given as a
 * string walks, relative to the `cwd` option, or to the working directory of
 * the process without one. Node takes a backslash in a pattern for a slash on
 * every system. Which links to directories Node enters depends on its version,
 * on the pattern and on an option, so all count. Patterns that start in one
 * directory share one walk.
 *
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Absolute paths of the directories.
 */
function listGlobReads(parameters: unknown[], slot: FileSlot): string[] {
  let options = parameters[1] as { cwd?: unknown } | undefined
  let cwd = typeof options === 'object' ? toPath(options.cwd) : null
  let depths = new Map<string, number>()
  for (let pattern of [parameters[0]].flat()) {
    let alternatives =
      typeof pattern === 'string' ?
        expandBraces(pattern.replaceAll('\\', '/'))
      : []
    for (let alternative of alternatives) {
      let { directory, depth } = getGlobWalk(alternative, cwd ?? process.cwd())
      depths.set(directory, Math.max(depth, depths.get(directory) ?? 0))
    }
  }
  return [...depths].flatMap(([directory, depth]) =>
    walkDirectories(directory, slot.original, {
      follow: true,
      hidden: true,
      depth,
    }),
  )
}

/**
 * Reads the flags with which a call of a function of `node:fs` opens a file:
 * the second argument of `open`, `flags` in the options of `createWriteStream`
 * and `flag` in those of the others, else the ones the function uses.
 *
 * @param base - Name of the function without `Sync`, such as `writeFile`.
 * @param parameters - Arguments of the call.
 * @returns Bits of the flags.
 */
function readOpenFlags(base: string, parameters: unknown[]): number {
  /**
   * Options of a call that opens a file; each function takes one of the two
   * names of the flags.
   */
  interface OpenOptions {
    flags?: unknown
    flag?: unknown
  }
  let given: unknown
  if (base === 'open') {
    ;[, given] = parameters
  } else if (base === 'createWriteStream') {
    given = ((parameters[1] ?? {}) as OpenOptions).flags
  } else {
    given = ((parameters[2] ?? {}) as OpenOptions).flag
  }
  if (typeof given === 'number') {
    return given
  }
  let letters = typeof given === 'string' ? given : OPENERS[base]!
  let bits = 0
  for (let letter of letters) {
    bits |= FLAG_BITS[letter] ?? 0
  }
  return bits
}

/**
 * Finds what a call of a function of `node:fs` that opens a path by flags does
 * with it. A file that the call empties, or makes when none is there, holds
 * only what the code writes from then on. So does a missing one that the call
 * makes in a directory of the code's own; elsewhere another run may find a file
 * there, which such a call would keep, by failing when it wants the file
 * missing. Such a call reads the path, and so does one that makes no file, as
 * whether it fails tells whether a file is there. A stream opens its file only
 * after the call, by `open`, which then tells what the stream wrote.
 *
 * @param base - Name of the function without `Sync`, such as `writeFile`.
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Paths read and changed, absolute; none when the first argument is no
 *   path, such as a descriptor.
 */
function getOpenAccess(
  base: string,
  parameters: unknown[],
  slot: FileSlot,
): FileAccess {
  let file = toPath(parameters[0])
  if (file === null) {
    return { changed: [], written: [], read: [] }
  }
  let bits = readOpenFlags(base, parameters)
  let creates = (bits & O_CREAT) !== 0
  let refuses = creates && (bits & O_EXCL) !== 0
  let owned =
    creates && (((bits & O_TRUNC) !== 0 && !refuses) || isVacant(file, slot))
  let reads =
    !owned && (!creates || refuses || (bits & (O_RDWR | O_WRONLY)) !== O_WRONLY)
  return {
    written: owned && base !== 'createWriteStream' ? [file] : [],
    changed: (bits & CHANGE_BITS) === 0 ? [] : [file],
    read: reads ? [file] : [],
  }
}

/**
 * Lists the paths a call of a function of `node:fs` reads that reads a path
 * given first: a recursive `readdir` or `opendir` reads the path and every
 * directory in it, and any other call the path; `loadEnvFile` without one reads
 * `.env`. A name that starts with `node:` is none: what maps a stack asks for
 * the source of every frame, and Node's own modules have no file.
 *
 * @param base - Name of the function without `Sync`, such as `readFile`.
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Absolute paths; none when the first argument is no path, such as a
 *   descriptor.
 */
function listReads(
  base: string,
  parameters: unknown[],
  slot: FileSlot,
): string[] {
  let given = base === 'loadEnvFile' ? (parameters[0] ?? '.env') : parameters[0]
  let first = toPath(given)
  if (first === null || String(given).startsWith('node:')) {
    return []
  }
  if (
    (base === 'readdir' || base === 'opendir') &&
    Boolean(
      (parameters[1] as { recursive?: unknown } | undefined | null)?.recursive,
    )
  ) {
    return walkDirectories(first, slot.original, {
      follow: base === 'readdir',
      hidden: true,
    })
  }
  return [first]
}

/**
 * Lists the paths a call of a function of `node:fs` changes that opens none by
 * flags: those at the arguments the function changes, where `mkdir` changes
 * only the directories it creates, the given one first, then each parent that
 * does not exist yet.
 *
 * @param base - Name of the function without `Sync`, such as `rename`.
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them.
 * @returns Absolute paths changed.
 */
function listChanges(
  base: string,
  parameters: unknown[],
  slot: FileSlot,
): string[] {
  let changed: string[] = []
  let indexes = WRITERS[base]!
  for (let index of indexes) {
    let file = toPath(parameters[index])
    if (file === null) {
      continue
    }
    if (base === 'mkdir') {
      while (!slot.original.existsSync(file)) {
        changed.push(file)
        file = getDirectory(file)
      }
    } else {
      changed.push(file)
    }
  }
  return changed
}

/**
 * Makes the asynchronous iterator `fs.promises.glob` returns run each step as
 * the work of a wrapped `glob`, whose own calls of `node:fs` report nothing.
 *
 * @param result - What `glob` returned: an asynchronous generator, or nothing
 *   for the callback form.
 * @param slot - Tracking state of the process.
 * @returns An iterator over the same values, or nothing.
 */
function guardIterator(result: unknown, slot: FileSlot): unknown {
  if (result === undefined) {
    return result
  }
  let generator = result as AsyncGenerator<unknown, unknown>
  let guarded: AsyncIterableIterator<unknown> = {
    return: value => slot.walking.run(true, () => generator.return(value)),
    next: () => slot.walking.run(true, () => generator.next()),
    [Symbol.asyncIterator]: () => guarded,
  }
  return guarded
}

/**
 * Lists the paths a call of a function of `node:fs` that changes paths reads
 * besides them: the source of a copy, a move or a hard link, and the target of
 * a symbolic link, relative to the link's directory.
 *
 * @param base - Name of the function without `Sync`, such as `copyFile`.
 * @param parameters - Arguments of the call.
 * @returns Absolute paths read, none for a function that reads no source.
 */
function listSourceReads(base: string, parameters: unknown[]): string[] {
  let first = toPath(parameters[0])
  if (first === null || !SOURCES.has(base)) {
    return []
  }
  if (base === 'symlink') {
    let link = toPath(parameters[1])
    return [
      link === null || typeof parameters[0] !== 'string' ?
        first
      : resolvePath(getDirectory(link), parameters[0]),
    ]
  }
  return [first]
}

/**
 * Tells whether the success of a call of a function of `node:fs` that opens no
 * path by flags tells the code whether something was at the path it changes: a
 * link, a copy with `COPYFILE_EXCL` and a `mkdir` that is not recursive fail
 * when something is there, and `truncate` and new times or rights when nothing
 * is.
 *
 * @param base - Name of the function without `Sync`, such as `link`.
 * @param parameters - Arguments of the call; the callback may stand where an
 *   option does, and is never turned into a number, which would call its code.
 * @returns Whether it does.
 */
function tellsPresence(base: string, parameters: unknown[]): boolean {
  let [, options, mode] = parameters
  if (base === 'copyFile') {
    return typeof mode === 'number' && (mode & COPYFILE_EXCL) !== 0
  }
  if (base === 'mkdir') {
    let given = options as { recursive?: unknown } | undefined | null
    return given?.recursive !== true
  }
  return TELLERS.has(base)
}

/**
 * Turns a path argument into an absolute path.
 *
 * @param value - Argument: a string, a `file:` URL or a buffer is a path;
 *   anything else, such as a descriptor, is not.
 * @returns The absolute path, or null when the argument is no path.
 */
function toPath(value: unknown): string | null {
  let file: string | null = null
  if (typeof value === 'string') {
    file = value
  } else if (isUrl(value)) {
    file = value.protocol === 'file:' ? readFileUrl(value) : null
  } else if (value instanceof Buffer) {
    file = value.toString()
  }
  return file === null ? null : resolvePath(file)
}

/**
 * Makes the callback of the callback form of `glob` or `cp`, the last argument,
 * run outside the work of the function, so its own calls of `node:fs` report as
 * those of the code do.
 *
 * @param parameters - Arguments of the call.
 * @param slot - Tracking state of the process.
 * @returns The arguments, with the callback replaced if there is one.
 */
function leaveWalk(parameters: unknown[], slot: FileSlot): unknown[] {
  let callback = parameters.at(-1)
  if (typeof callback !== 'function') {
    return parameters
  }
  return [
    ...parameters.slice(0, -1),
    (...values: unknown[]): unknown =>
      slot.walking.exit(() => apply(callback, undefined, values) as unknown),
  ]
}

/**
 * Tells whether `node:fs` takes a value as a URL. It checks the shape, not the
 * class, as Node does, so the `URL` of another realm counts too, such as
 * jsdom's in the tests of a Jest project.
 *
 * @param value - Argument of a call.
 * @returns Whether it has a `href` and a `protocol`, and neither `auth` nor
 *   `path`, which a result of the legacy `url.parse` has.
 */
function isUrl(value: unknown): value is URL {
  let url = value as
    | Partial<Record<'protocol' | 'auth' | 'href' | 'path', unknown>>
    | undefined
    | null
  return (
    Boolean(url?.href) &&
    Boolean(url?.protocol) &&
    url?.auth === undefined &&
    url?.path === undefined
  )
}

/**
 * Tells whether nothing is at a path in a directory that the code made under a
 * name of its own, so that no other run finds anything there either.
 *
 * @param file - Absolute path.
 * @param slot - Tracking state of the process, with the functions as Node made
 *   them, while it has a receiver.
 * @returns Whether only the code can make something there.
 */
function isVacant(file: string, slot: FileSlot): boolean {
  return slot.receiver!.temporary(file) && !slot.original.existsSync(file)
}
