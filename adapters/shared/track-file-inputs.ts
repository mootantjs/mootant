import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { FileInputTracking } from './types/file-input-tracking'
import type { FileAccessReceiver } from './track-file-reads'

import { trackFileReads } from './track-file-reads'

/**
 * Functions of `node:path` as this module loads, since code it watches may
 * replace them, and its separator.
 */
let {
  dirname: getDirectory,
  resolve: resolvePath,
  basename: getName,
  isAbsolute,
  sep,
} = path

/**
 * `fs.realpathSync` as this module loads, which reports nothing.
 */
let getRealPath = realpathSync

/**
 * Starts recording the files and directories code reads through `node:fs`, and
 * which of them it changed itself: the path it changed or the directory that
 * path is in. A read counts unless the code wrote that path as a whole earlier,
 * since then it reads its own output and not an input, as with a directory
 * `mkdtemp` made or a copy `cp` wrote; after a write that failed, or that kept
 * what was there or would have, be it by failing, it still counts. Anything
 * else in a directory the code made counts, as it may come from what no read
 * names, such as a child process or a link. A path is taken as given and by the
 * real path of its directory, so a read or a module that names it by that path,
 * as `require` does, is the same.
 *
 * @param accept - Tells whether a path counts when it is read.
 * @param added - Receives each path that counts as it is first read, if given.
 * @param changed - Receives each path that the code is about to change, or
 *   opens in a way that lets it, by the real path of its directory, but for
 *   those that `mkdtemp` made and what lies in them, which no other run of the
 *   code finds; if given.
 * @returns The files read so far, whether a path is one the code wrote or lies
 *   in a directory that `mkdtemp` made, the functions that take in a path which
 *   it reads or changes in another way than through `node:fs`, the function
 *   that returns what was read, and the one that stops recording and returns
 *   it.
 */
export function trackFileInputs(
  accept: (file: string) => boolean,
  added?: (file: string) => void,
  changed?: (file: string) => void,
): FileInputTracking {
  let written = new Set<string>()
  let touched = new Set<string>()
  let created = new Set<string>()
  let files = new Set<string>()

  /**
   * Notes a path that the code changes.
   *
   * @param file - Absolute path.
   * @returns The path by the real path of its directory.
   */
  function touch(file: string): string {
    let canonical = getCanonicalPath(file)
    for (let form of [file, canonical]) {
      touched.add(form).add(getDirectory(form))
    }
    return canonical
  }

  /**
   * Notes a path that the code wrote as a whole.
   *
   * @param file - Absolute path.
   * @returns The path by the real path of its directory.
   */
  function own(file: string): string {
    let canonical = touch(file)
    written.add(file).add(canonical)
    return canonical
  }

  let receiver: FileAccessReceiver = {
    read: file => {
      if (accept(file) && !written.has(file) && !files.has(file)) {
        files.add(file)
        added?.(file)
      }
    },
    change: file => {
      let canonical = touch(file)
      if (!isInside(canonical, created)) {
        changed?.(canonical)
      }
    },
    temporary: file =>
      created.size > 0 && isInside(getCanonicalPath(file), created),
    create: directory => {
      created.add(own(directory))
    },
    write: file => {
      own(file)
    },
  }
  trackFileReads(receiver)
  let tracking: FileInputTracking = {
    list: () => ({
      modified: [...files].filter(file => touched.has(file)).toSorted(),
      files: [...files].toSorted(),
    }),
    stop: () => {
      trackFileReads(null)
      return tracking.list()
    },
    owns: file => written.has(file),
    ...receiver,
    files,
  }
  return tracking
}

/**
 * Finds the path a file has through the real path of the nearest directory
 * above it that exists, since a write may name the file before it or its
 * directory does. The real path is the one `require` gives a module, but Node
 * calls `path.resolve` and, from Node 26 on, `path.isAbsolute` to find it. So
 * once code replaced one of them, as a test's `vi.spyOn(path, 'resolve')` does,
 * it is the one of the operating system, which differs only in how it spells
 * some directories, such as those with a short name on Windows. Nor is
 * `path.join` of use here, as it calls `path.normalize`.
 *
 * @param file - Absolute path.
 * @returns The path, or the given one when no directory above it exists.
 */
function getCanonicalPath(file: string): string {
  let findRealPath =
    path.resolve === resolvePath && path.isAbsolute === isAbsolute ?
      getRealPath
    : getRealPath.native
  let directory = getDirectory(file)
  let rest = getName(file)
  for (;;) {
    try {
      let real = findRealPath(directory)
      return `${real}${real.endsWith(sep) ? '' : sep}${rest}`
    } catch {}
    if (directory === getDirectory(directory)) {
      return file
    }
    rest = `${getName(directory)}${sep}${rest}`
    directory = getDirectory(directory)
  }
}

/**
 * Tells whether a path is one of some directories or lies in one.
 *
 * @param file - Absolute path.
 * @param directories - Absolute paths of the directories.
 * @returns Whether it does.
 */
function isInside(file: string, directories: ReadonlySet<string>): boolean {
  let current = file
  let above = getDirectory(current)
  while (above !== current && !directories.has(current)) {
    current = above
    above = getDirectory(current)
  }
  return directories.has(current)
}
