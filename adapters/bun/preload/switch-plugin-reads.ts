import type { BunApi } from 'bun'

import { syncBuiltinESMExports } from 'node:module'
import fs from 'node:fs'

import { replaceMethod } from './replace-method'

/**
 * Names of the encoding in which code is written, as `node:fs` takes them.
 */
const UTF8 = /^utf-?8$/iu

/**
 * Makes the ways in which the compile plugins of a project read a file as text
 * give the switched text of a file they compile: `readFileSync`, `readFile` and
 * `promises.readFile` of `node:fs`, named imports of them too, and `text()` of
 * `Bun.file`, each called with the path that Bun gave the plugin. Any other
 * way, such as a read as bytes or as `latin1`, from which a plugin may make the
 * key of a cache, gives what is on the disk.
 *
 * @param bun - The object `Bun`.
 * @param compiles - Tells whether a plugin may be compiling a module of the
 *   switched file with this path.
 * @param getText - Gives the text for such a file, from its path and the text
 *   on the disk.
 */
export function switchPluginReads(
  bun: BunApi,
  compiles: (file: string) => boolean,
  getText: (file: string, code: string) => string,
): void {
  /**
   * Gives what a read returns.
   *
   * @param parameters - Arguments of the call: what it named, then the encoding
   *   or options that may have one.
   * @param read - What was read.
   * @returns The switched text of such a file that was read as text, else what
   *   was read.
   */
  function swap([file, options]: unknown[], read: unknown): unknown {
    let { encoding = options } = (options ?? {}) as { encoding?: unknown }
    return (
        typeof file === 'string' &&
          typeof read === 'string' &&
          UTF8.test(String(encoding)) &&
          compiles(file)
      ) ?
        getText(file, read)
      : read
  }

  replaceMethod(fs, 'readFileSync', (read, parameters) =>
    swap(parameters, read(...parameters)),
  )
  replaceMethod(fs, 'readFile', (read, parameters) => {
    let done = parameters.at(-1) as (error: unknown, text: unknown) => void
    return typeof done === 'function' ?
        read(...parameters.slice(0, -1), (error: unknown, text: unknown) => {
          done(error, swap(parameters, text))
        })
      : read(...parameters)
  })
  replaceMethod(fs.promises, 'readFile', async (read, parameters) =>
    swap(parameters, await read(...parameters)),
  )
  syncBuiltinESMExports()
  replaceMethod(bun, 'file', (open, parameters) => {
    let [name] = parameters
    let file = open(...parameters) as object
    if (typeof name === 'string' && compiles(name)) {
      replaceMethod(file, 'text', async read =>
        swap([name, 'utf8'], await read()),
      )
    }
    return file
  })
}
