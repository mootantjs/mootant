import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { TypescriptApi } from '../../types/source/typescript-api'

import { locatePackage } from '../files/locate-package'
import { resolveExport } from '../files/resolve-export'

/**
 * Imports the `typescript` of a project, an optional peer dependency, for the
 * type check of survivors: the copy Node.js finds from the project root, never
 * one next to mootant, as the check must read the project's code as its own
 * compiler does. A package whose main export has no `createLanguageService`,
 * such as TypeScript 7, which has no JavaScript API, is not used.
 *
 * @param root - Project root.
 * @returns The API, or why it cannot be used, as the end of a sentence.
 */
export async function loadTypescript(
  root: string,
): Promise<{ typescript: TypescriptApi } | { problem: string }> {
  let directory = locatePackage('typescript', root)
  if (directory === null) {
    return {
      problem: `typescript is not installed in ${root}. Install it, or set "typecheck" to false in "run" to hide this warning.`,
    }
  }
  let loaded: { default?: Partial<TypescriptApi> } & Partial<TypescriptApi>
  let version: unknown
  try {
    ;({ version } = JSON.parse(
      readFileSync(path.join(directory, 'package.json'), 'utf8'),
    ) as { version?: unknown })
    loaded = (await import(
      pathToFileURL(resolveExport(directory, '.')).href
    )) as typeof loaded
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error)
    return {
      problem: `the typescript in ${directory} cannot be loaded: ${message}`,
    }
  }
  let typescript = loaded.default ?? loaded
  if (typeof typescript.createLanguageService !== 'function') {
    return {
      problem: `TypeScript ${String(version)} has no JavaScript API. Set "typecheck" to false in "run" to hide this warning.`,
    }
  }
  return { typescript: typescript as TypescriptApi }
}
