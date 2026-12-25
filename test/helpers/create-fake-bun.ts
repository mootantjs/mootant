import type { BunApi } from 'bun'

import path from 'node:path'

/**
 * Makes the object `Bun` for the child code of the Bun adapter, which has no
 * such object on Node. Its parsers of settings read JSON, that of modules finds
 * one export and no import in every text, it finds only the modules whose names
 * start with a dot or a slash, whether they exist or not, and instead of
 * starting a process or a scan it gives back what it was called with.
 *
 * @param fields - What differs from a Bun 1.5.0 that runs no file and takes
 *   plugins without a use for them.
 * @returns The object.
 */
export function createFakeBun(fields: Partial<BunApi> = {}): BunApi {
  class Glob {}
  Object.assign(Glob.prototype, {
    scanSync: (...parameters: unknown[]) => parameters,
    scan: (...parameters: unknown[]) => parameters,
  })
  class Transpiler {}
  Object.assign(Transpiler.prototype, {
    scan: () => ({ exports: ['a'], imports: [] }),
  })
  return {
    resolveSync: (name, directory) => {
      if (!/^[./]/u.test(name)) {
        throw new Error(`Cannot find ${name}`)
      }
      return path.resolve(directory, name)
    },
    plugin: Object.assign(() => {}, { clearAll: () => {} }),
    JSONC: { parse: text => JSON.parse(text) as unknown },
    TOML: { parse: text => JSON.parse(text) as unknown },
    file: () => ({ text: () => Promise.resolve('') }),
    spawnSync: (...parameters) => parameters,
    spawn: (...parameters) => parameters,
    Transpiler: Transpiler as never,
    revision: '9749a871a',
    version: '1.5.0',
    main: '',
    Glob,
    ...fields,
  }
}
