import path from 'node:path'

import type { FileInputTracking } from '../../shared/types/file-input-tracking'

import { listModulePlaces } from '../../shared/list-module-places'

/**
 * Functions of `node:path` as this module loads, since a test may replace them.
 */
let { dirname: getDirectory, resolve: resolvePath } = path

/**
 * Reports what the modules of a vm only look for with `require.resolve`, as
 * nothing that Jest's resolver reads counts (`listModulePlaces`). The function
 * is one of the part of the runtime that makes each `require` where there is
 * one, as in Jest 30.5, and else of the runtime itself; with neither, as in a
 * runtime of the project, nothing is reported. A module of `setupFiles` runs
 * before Jest calls the test framework, so what it looks for is not reported.
 *
 * @param runtime - Jest's runtime of the unit, as Jest hands it to the test
 *   framework.
 * @param config - Configuration of the project.
 * @param config.moduleFileExtensions - Extensions that Jest tries, without the
 *   dot.
 * @param inputs - Tracking of the files that the unit reads, which takes the
 *   absolute paths.
 */
export function trackRuntimeResolves(
  runtime: object,
  config: { moduleFileExtensions: readonly string[] },
  inputs: Pick<FileInputTracking, 'owns' | 'read'>,
): void {
  /**
   * Arguments of `require.resolve` as Jest makes it, with the path of the
   * module that looks for another one first.
   */
  type Search = [from: string, name: string, options?: { paths?: string[] }]
  let builder = Reflect.get(runtime, 'requireBuilder') as undefined | object
  let holder = builder ?? runtime
  let key = builder === undefined ? '_requireResolve' : 'resolve'
  let find = Reflect.get(holder, key) as
    ((this: unknown, ...parameters: Search) => string) | undefined
  if (typeof find !== 'function') {
    return
  }

  let extensions = config.moduleFileExtensions.map(extension => `.${extension}`)
  let { owns, read } = inputs

  /**
   * Reports the paths that decide what a search gives.
   *
   * @param file - What Jest found, or null.
   * @param search - Arguments of `require.resolve`.
   */
  function report(file: string | null, search: Search): void {
    let [from, name, options] = search
    let own = getDirectory(from)
    let directories = (options?.paths ?? ['']).map(directory =>
      resolvePath(own, directory),
    )
    let places = listModulePlaces({ directories, extensions, name, owns }, file)
    for (let place of places) {
      read(place)
    }
  }

  /**
   * Finds the file of a module and reports the paths that decide it. An error
   * in the report, as with a string of paths, which Jest takes, stays out of
   * the code and leaves the file alone.
   *
   * @param parameters - Path of the module that looks for it, its name and the
   *   options of `require.resolve`.
   * @returns What Jest finds.
   */
  function patchedFind(this: unknown, ...parameters: Search): string {
    let file: string | null = null
    try {
      file = find!.apply(this, parameters)
      return file
    } finally {
      try {
        report(file, parameters)
      } catch {
        if (file !== null) {
          read(file)
        }
      }
    }
  }
  Reflect.set(holder, key, patchedFind)
}
