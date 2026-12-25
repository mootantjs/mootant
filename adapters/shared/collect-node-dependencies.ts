import path from 'node:path'

import type { UnitEndRecord } from './types/unit-end-record'
import type { UnitRecord } from './types/unit-record'

import { BABEL_WORKER_VARIABLE } from './babel-worker-variable'
import { listTsconfigFiles } from './list-tsconfig-files'
import { listModuleInputs } from './list-module-inputs'
import { listLoadedFiles } from './list-loaded-files'

/**
 * Lists what a test file depended on in a test process that reached its end:
 * the test file, the modules the process loaded (`listLoadedFiles`) and the
 * files the test code read that count as inputs (`createInputFilter`), under
 * `node_modules` too, without the files in the directory of mootant's preload,
 * and what decides how the modules load (`listModuleInputs`), the
 * `tsconfig.json` files only when tsx compiles modules, and none in
 * `node_modules`, where tsx takes none. A process whose `@babel/register`
 * compiled in a worker thread, which its read of the variable that marks that
 * worker shows (`BABEL_WORKER_VARIABLE`), gets no list: the worker loads
 * Babel's config files, plugins and presets, and the modules they require,
 * where the tracker does not see them, so no list would hold them all.
 *
 * @param input - Records of the process and what to look up.
 * @param input.records - Records of the process, the adapter's own among them.
 * @param input.file - Absolute path of the test file.
 * @param input.preload - Absolute path of mootant's preload.
 * @param input.tsx - Whether the test processes load tsx.
 * @param input.cache - Lists found before by directory and the copy of each
 *   path listed so far, shared by the test files of a run.
 * @returns Absolute paths, sorted, or null when the process did not reach its
 *   end or compiled in Babel's worker thread.
 */
export function collectNodeDependencies(input: {
  cache: {
    tsconfigs: Map<string, string[]>
    packages: Map<string, string[]>
    paths: Map<string, string>
  }
  records: readonly ({ kind: string } | UnitEndRecord | UnitRecord)[]
  preload: string
  file: string
  tsx: boolean
}): string[] | null {
  let { records, cache, file } = input
  let end = (records as readonly (UnitEndRecord | UnitRecord)[]).find(
    record => record.kind === 'end',
  )
  if (end === undefined || end.environment.includes(BABEL_WORKER_VARIABLE)) {
    return null
  }
  let excluded = path.dirname(input.preload) + path.sep
  /**
   * Tells whether a path a record named counts: an absolute one outside the
   * directory of mootant's preload.
   *
   * @param candidate - Path a record named.
   * @returns Whether it counts.
   */
  function counts(candidate: string): boolean {
    return path.isAbsolute(candidate) && !candidate.startsWith(excluded)
  }
  let packages = `${path.sep}node_modules${path.sep}`
  return listModuleInputs(
    {
      modules: [file, ...listLoadedFiles(records)].filter(counts),
      files: end.files.filter(counts),
    },
    cache,
    directory =>
      input.tsx && !`${directory}${path.sep}`.includes(packages) ?
        listTsconfigFiles(directory, cache.tsconfigs)
      : [],
  )
}
