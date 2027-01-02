import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { NativeTypescriptApi } from '../../types/source/native-typescript-api'
import type { TypescriptApi } from '../../types/source/typescript-api'
import type { TypeChecker } from './create-type-checker'

import { createNativeChecker } from './create-native-checker'
import { createTypeChecker } from './create-type-checker'
import { locatePackage } from '../files/locate-package'
import { resolveExport } from '../files/resolve-export'

/**
 * Loads the `typescript` of a project, an optional peer dependency, for the
 * type check of survivors: the copy Node.js finds from the project root, never
 * one next to mootant, as the check must read the project's code as its own
 * compiler does. What the package exports picks the checker, so nothing else
 * has to know the version: the language service of the main export, as in
 * TypeScript 6 and before (`createTypeChecker`), else the API of
 * `typescript/sync` and `typescript/fs`, as in TypeScript 7.1 and later
 * (`createNativeChecker`). TypeScript 7.0 has neither, nor does a damaged
 * package; the version only tells which of the two it is.
 *
 * @param root - Project root.
 * @returns Creator of a checker of the program of a `tsconfig.json`, or why
 *   `typescript` cannot be used, as the end of a sentence.
 */
export async function loadTypescript(
  root: string,
): Promise<
  { createChecker(config: string): TypeChecker } | { problem: string }
> {
  let directory = locatePackage('typescript', root)
  if (directory === null) {
    return {
      problem: `typescript is not installed in ${root}. Install it, or set "typecheck" to false in "run" to hide this warning.`,
    }
  }
  let version: unknown
  try {
    let manifest = JSON.parse(
      readFileSync(path.join(directory, 'package.json'), 'utf8'),
    ) as { exports?: Record<string, unknown> | null; version?: unknown }
    ;({ version } = manifest)
    let typescript = await importEntry<TypescriptApi>(directory, '.')
    if (typeof typescript.createLanguageService === 'function') {
      return {
        createChecker: config =>
          createTypeChecker(typescript as TypescriptApi, config),
      }
    }
    if (manifest.exports?.['./sync']) {
      let native = {
        ...(await importEntry<NativeTypescriptApi>(directory, './sync')),
        ...(await importEntry<NativeTypescriptApi>(directory, './fs')),
      }
      if (
        typeof native.API === 'function' &&
        typeof native.createFileSystemLayer === 'function'
      ) {
        return {
          createChecker: config =>
            createNativeChecker(native as NativeTypescriptApi, config),
        }
      }
    }
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error)
    return {
      problem: `the typescript in ${directory} cannot be loaded: ${message}`,
    }
  }
  let problem = `the typescript ${String(version)} in ${directory} does not export the API that mootant needs. Install it again`
  if (String(version).startsWith('7.0.')) {
    problem = `TypeScript ${String(version)} has no stable API. Update it to 7.1 or later`
  }
  return {
    problem: `${problem}, or set "typecheck" to false in "run" to hide this warning.`,
  }
}

/**
 * Imports an entry of a package.
 *
 * @param directory - Directory of the package.
 * @param subpath - Entry of the package: `.` or a path starting with `./`.
 * @returns Its default export, or its named ones when it has none.
 */
async function importEntry<Api>(
  directory: string,
  subpath: string,
): Promise<Partial<Api>> {
  let loaded = (await import(
    pathToFileURL(resolveExport(directory, subpath)).href
  )) as { default?: Partial<Api> } & Partial<Api>
  return loaded.default ?? loaded
}
