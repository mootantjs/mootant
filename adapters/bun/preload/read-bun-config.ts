import type { BunApi } from 'bun'

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

import type { BunHelperRequest } from '../types/bun-helper-request'
import type { BunConfig } from '../types/bun-helper-record'

import { createRecordWriter } from '../../shared/preload/create-record-writer'
import { getErrorMessage } from '../../shared/get-error-message'

/**
 * Answers the start of a session in a process of the project's Bun: first which
 * Bun this is, then the project's config, read as Bun reads it, TOML by the
 * extension and JSON with comments otherwise, with the modules to preload and
 * the file of each, as Bun finds them from the root. The plugins of
 * `[serve.static]` become absolute, since Bun finds them from the folder of the
 * config, and mootant's copies of it lie elsewhere. Nothing of the project
 * runs.
 *
 * @param bun - The object `Bun`.
 * @param request - What to read, and where the answers go.
 */
export function readBunConfig(bun: BunApi, request: BunHelperRequest): void {
  let { config: file, root } = request
  let write = createRecordWriter(request.out)
  write({
    binary: process.execPath,
    revision: bun.revision,
    version: bun.version,
    kind: 'runtime',
  })
  /**
   * Finds the file of a module.
   *
   * @param name - Module as written.
   * @param directory - Directory to look from.
   * @returns Absolute path, or null when Bun finds none.
   */
  function find(name: string, directory: string): string | null {
    try {
      return bun.resolveSync(name, directory)
    } catch {
      return null
    }
  }
  try {
    let config = parseConfig(bun, request)
    let { plugins } = config.serve?.static ?? {}
    if (plugins !== undefined) {
      config.serve = {
        ...config.serve,
        static: {
          ...config.serve?.static,
          plugins: [plugins]
            .flat()
            .map(name => find(name, path.dirname(file)) ?? name),
        },
      }
    }
    let preloads = [...[config.test?.preload ?? []].flat(), ...request.modules]
    write({
      files: preloads.map(name => find(name, root)),
      kind: 'config',
      preloads,
      config,
    })
  } catch (error) {
    write({ message: getErrorMessage(error), kind: 'failed' })
  }
}

/**
 * Reads and parses the config file.
 *
 * @param bun - The object `Bun`.
 * @param request - What to read.
 * @returns The config, without the byte order mark that may start its text; an
 *   empty one for a missing file that may be missing, and for a file without
 *   settings.
 * @throws When the file cannot be read or parsed.
 */
function parseConfig(bun: BunApi, request: BunHelperRequest): BunConfig {
  let { config: file } = request
  if (request.optional && !existsSync(file)) {
    return {}
  }
  let { parse } = file.endsWith('.toml') ? bun.TOML : bun.JSONC
  let bytes = readFileSync(file)
  let wide = bytes[0] === 0xff && bytes[1] === 0xfe
  let decoder = new TextDecoder(wide ? 'utf-16le' : 'utf8')
  return (parse(decoder.decode(bytes)) as BunConfig | null) ?? {}
}
