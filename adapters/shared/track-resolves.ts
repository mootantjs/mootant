import { Module } from 'node:module'
import path from 'node:path'

import type { FileInputTracking } from './types/file-input-tracking'

import { listModulePlaces } from './list-module-places'

/**
 * Global slot of the current tracking, which is there once Node's loader is
 * wrapped.
 */
const SLOT = Symbol.for('mootant.resolves')

/**
 * Functions of `node:path` as this module loads, since code it watches may
 * replace them.
 */
let { dirname: getDirectory, resolve: resolvePath } = path

/**
 * Reports what decides what code gets that looks for a module with
 * `require.resolve`, also through `createRequire`, as Node looks for it past
 * `node:fs` (`listModulePlaces`). Of what `require` looks for, which counts as
 * it loads, only the link or the `package.json` that led to it is reported:
 * from the call of `Module._load` until the module it found runs, the loader
 * works for a module that loads. Node's loader is wrapped once per process or
 * worker.
 *
 * @param inputs - Tracking of the files that the code reads, which takes the
 *   absolute paths until the next call replaces it.
 */
export function trackResolves(
  inputs: Pick<FileInputTracking, 'owns' | 'read'>,
): void {
  /**
   * A function of Node's CommonJS loader.
   */
  type Step = (this: unknown, ...parameters: unknown[]) => unknown

  /**
   * Arguments of `Module._resolveFilename`, of which these are read.
   */
  type Search = [
    name: string,
    parent: { filename?: string | null } | undefined,
    isMain: unknown,
    options?: { paths?: string[] },
  ]

  let global = globalThis as { [SLOT]?: { inputs: typeof inputs } }
  if (global[SLOT] !== undefined) {
    global[SLOT].inputs = inputs
    return
  }
  let slot = { inputs }
  global[SLOT] = slot
  let find = Reflect.get(Module, '_resolveFilename') as Step
  let loading = false

  /**
   * Wraps a function of the loader so that it notes, while it runs, whether
   * what is looked for is about to load.
   *
   * @param target - Object with the function.
   * @param name - Its name.
   * @param loads - What it notes.
   */
  function note(target: object, name: string, loads: boolean): void {
    let step = Reflect.get(target, name) as Step
    Reflect.set(
      target,
      name,
      function (this: unknown, ...parameters: unknown[]): unknown {
        let before = loading
        loading = loads
        try {
          return step.apply(this, parameters)
        } finally {
          loading = before
        }
      },
    )
  }

  /**
   * Reports the paths that decide what a search gives.
   *
   * @param file - What Node found, or null.
   * @param search - Arguments of `Module._resolveFilename`.
   * @param loads - Whether the module then loads.
   */
  function report(file: string | null, search: Search, loads: boolean): void {
    let { owns, read } = slot.inputs
    let [name, parent, , options] = search
    let extensions = Object.keys(Reflect.get(Module, '_extensions') as object)
    let directories =
      options?.paths?.map(directory => resolvePath(directory)) ??
      [parent?.filename ?? []].flat().map(own => getDirectory(own))
    let places = listModulePlaces(
      { directories, extensions, loads, name, owns },
      file,
    )
    for (let place of places) {
      read(place)
    }
  }

  /**
   * Finds the file of a module, and reports the paths that decide it. An error
   * in the report, as with a list of paths that Node takes though one of them
   * is none, stays out of the code and leaves the file alone.
   *
   * @param parameters - Arguments of `Module._resolveFilename`.
   * @returns What Node finds.
   */
  function patchedFind(this: unknown, ...parameters: Search): unknown {
    let loads = loading
    let file: string | null = null
    try {
      file = find.apply(this, parameters) as string
      return file
    } finally {
      try {
        report(file, parameters, loads)
      } catch {
        if (file !== null && !loads) {
          slot.inputs.read(file)
        }
      }
    }
  }

  note(Module, '_load', true)
  note(Module.prototype, 'load', false)
  Reflect.set(Module, '_resolveFilename', patchedFind)
}
