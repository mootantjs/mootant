import path from 'node:path'

import type { ListMutantsOptions } from '../../types/testing/list-mutants-options'
import type { PreparedMutators } from '../config/prepare-mutators'

import { isDeclarationFile } from '../parser/is-declaration-file'
import { prepareMutators } from '../config/prepare-mutators'
import { findClosestName } from '../text/find-closest-name'
import { getDisplayPath } from '../files/get-display-path'
import { validateConfig } from '../config/validate-config'
import { isSourceFile } from '../files/is-source-file'
import { isRecord } from '../plugins/is-record'

/**
 * Snippet of a listing with the mutators and settings to list it with.
 */
export interface PreparedListing extends PreparedMutators {
  /**
   * Whether the candidates that were considered and not emitted are listed.
   */
  skipped: boolean

  /**
   * Name of the snippet as reports print the path of a file, relative to the
   * working directory of the process with `/` separators; its extension selects
   * the language.
   */
  filename: string

  /**
   * Text of the snippet.
   */
  code: string
}

/**
 * Where the options of a listing come from, as messages name it.
 */
const ORIGIN = 'the options of listMutants'

/**
 * Keys of the options of a listing.
 */
let optionKeys = [
  'code',
  'extends',
  'filename',
  'mutators',
  'plugins',
  'settings',
  'skipped',
]

/**
 * Checks the options of a listing and prepares its mutators as a run prepares
 * those of a configuration file (see `prepareMutators`), with no preset when
 * the options extend none. The plugins, presets, mutator settings and settings
 * get every check of a configuration file, with its messages, which name the
 * options of listMutants in place of the file. Options that turn every mutator
 * off list nothing, as a configuration file does, but options without
 * `mutators` and `extends` are a mistake, since they cannot turn one on. The
 * file name is normalized without the file system as `mootant list` prints a
 * path (see `getDisplayPath`), relative to the working directory of the
 * process: so `./src/a.ts`, `src/b/../a.ts` and, on Windows, `src\a.ts` name
 * `src/a.ts` from any working directory, and the mutants get the ids that the
 * CLI gives them when that is the path of the file from the root of the project
 * (see `ListMutantsOptions.filename`).
 *
 * @param options - Snippet, file name, plugins, presets and settings of the
 *   listing.
 * @returns The snippet with its active mutators, settings and known ids.
 * @throws Error - When an option is unknown or has the wrong type, the options
 *   give neither `mutators` nor `extends`, the file name is not one that
 *   mootant lists, the plugins, presets, mutator settings or settings are
 *   invalid, or a preset or mutator id is unknown.
 */
export function prepareListing(options: ListMutantsOptions): PreparedListing {
  let problem = getListingProblem(options)
  if (problem !== null) {
    throw new Error(`Invalid configuration in ${ORIGIN}: ${problem}.`)
  }
  let config = validateConfig(
    {
      mutators: options.mutators,
      settings: options.settings,
      extends: options.extends,
      plugins: options.plugins,
    },
    ORIGIN,
  )
  let prepared = prepareMutators(
    { ...config, extends: config.extends ?? [] },
    ORIGIN,
  )
  if (config.mutators === undefined && config.extends === undefined) {
    throw new Error(
      `Invalid configuration in ${ORIGIN}: no mutator is on without "mutators" or "extends". Turn one on in "mutators", or extend a preset in "extends".`,
    )
  }
  return {
    ...prepared,
    filename: getDisplayPath(
      path.resolve(options.filename ?? 'example.ts'),
      process.cwd(),
    ),
    skipped: options.skipped ?? false,
    code: options.code,
  }
}

/**
 * Finds what is wrong with the options of a listing besides the keys they share
 * with a configuration: they must be an object with only known keys, a string
 * `code`, a `filename` that mootant lists and a boolean `skipped`.
 *
 * @param options - Options of the listing as the caller passed them.
 * @returns Description of the first problem, or null when there is none.
 */
function getListingProblem(options: unknown): string | null {
  if (!isRecord(options)) {
    return 'they must be an object'
  }
  for (let key of Object.keys(options)) {
    if (!optionKeys.includes(key)) {
      let closest = findClosestName(key, optionKeys)
      let suggestion = closest === null ? '' : ` (did you mean "${closest}"?)`
      return `"${key}" is not an option${suggestion}`
    }
  }
  let { filename, skipped, code } = options
  if (typeof code !== 'string') {
    return '"code" must be a string'
  }
  if (filename !== undefined) {
    if (typeof filename !== 'string') {
      return '"filename" must be a string'
    }
    if (isDeclarationFile(filename)) {
      return '"filename" names a declaration file, which has nothing to mutate'
    }
    if (!isSourceFile(filename)) {
      return '"filename" must end with the extension of a JavaScript or TypeScript file or of a Vue, Svelte or Astro component'
    }
  }
  if (skipped !== undefined && typeof skipped !== 'boolean') {
    return '"skipped" must be true or false'
  }
  return null
}
