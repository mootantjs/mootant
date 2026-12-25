import path from 'node:path'

import type { BunRecord } from './types/bun-record'

import { listLoadedFiles } from '../shared/list-loaded-files'

/**
 * Folders of mootant's own code, some of which each test process loads.
 */
const OWN_FOLDERS = ['adapters', 'core'].map(name =>
  path.join(import.meta.dirname, '../..', name),
)

/**
 * Lists the files of the modules that a test process loaded, those that only
 * Bun's cache of modules has among them, such as an addon, but not mootant's
 * own. The query of an import is no part of its file, and a module under a
 * namespace of a plugin has none.
 *
 * @param records - Records of the process.
 * @param directory - Folder of the session, with modules that mootant wrote.
 * @returns Absolute paths, each once.
 */
export function listBunModules(
  records: readonly BunRecord[],
  directory: string,
): Set<string> {
  let own = [...OWN_FOLDERS, directory].map(folder => folder + path.sep)
  let files = [...listLoadedFiles(records)]
    .filter(
      id => path.isAbsolute(id) && own.every(folder => !id.startsWith(folder)),
    )
    .map(id => id.split('?', 1)[0]!)
  return new Set(files)
}
