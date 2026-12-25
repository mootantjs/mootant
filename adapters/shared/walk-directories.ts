import type { Dirent } from 'node:fs'
import type fs from 'node:fs'

import path from 'node:path'

/**
 * `path.join` as this module loads, since code whose reads mootant tracks may
 * replace it.
 */
let joinPaths = path.join

/**
 * Lists the directories a recursive listing reads: the path itself, whether it
 * is a directory or not, and every directory in it. A listing that follows
 * links to directories reads such a link by its own path, and enters each link
 * once, however many paths lead to it, so a loop of links ends and links to
 * directories with links do not multiply. `node_modules` is listed but not
 * walked into, as a listing of a project would read every installed package
 * then, while the files of packages count where they are read.
 *
 * @param file - Absolute path of the listed directory.
 * @param original - Functions of `node:fs` that report no read.
 * @param options - What the listing enters.
 * @param options.follow - Whether it follows links to directories.
 * @param options.hidden - Whether it enters directories whose names start with
 *   a dot.
 * @param options.depth - How many levels below the path it goes, all of them by
 *   default.
 * @returns Absolute paths of the directories, the listed path first.
 */
export function walkDirectories(
  file: string,
  original: Pick<typeof fs, 'realpathSync' | 'readdirSync' | 'statSync'>,
  options: { follow: boolean; hidden: boolean; depth?: number },
): string[] {
  let { depth = Infinity, follow, hidden } = options
  let read = [file]
  let links = new Set<string>()
  let directories = [{ directory: file, left: depth }]
  for (let index = 0; index < directories.length; index += 1) {
    let { directory, left } = directories[index]!
    if (left === 0) {
      break
    }
    let real: undefined | string
    let entries: Dirent[] = []
    try {
      entries = original.readdirSync(directory, { withFileTypes: true })
    } catch {}
    for (let entry of entries) {
      if (!hidden && entry.name.startsWith('.')) {
        continue
      }
      let child = joinPaths(directory, entry.name)
      let listed = entry.isDirectory()
      let entered = listed
      if (follow && entry.isSymbolicLink()) {
        try {
          listed = original.statSync(child).isDirectory()
          if (listed) {
            real ??= original.realpathSync(directory)
            let link = joinPaths(real, entry.name)
            entered = !links.has(link)
            links.add(link)
          }
        } catch {}
      }
      if (listed) {
        read.push(child)
      }
      if (entered && entry.name !== 'node_modules') {
        directories.push({ directory: child, left: left - 1 })
      }
    }
  }
  return read
}
