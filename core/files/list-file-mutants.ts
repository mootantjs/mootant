import { readFile } from 'node:fs/promises'

import type { PresetSettings } from '../../types/config/preset-settings'
import type { ActiveMutator } from '../../types/mutator/active-mutator'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { ChangedLines } from '../../types/git/changed-lines'
import type { Diagnostic } from '../../types/mutant/diagnostic'

import { loadTemplateCompilers } from '../parser/load-template-compilers'
import { getComponentFramework } from '../parser/get-component-framework'
import { generateFileMutants } from '../generate/generate-file-mutants'
import { assertUniqueIds } from '../identity/assert-unique-ids'
import { isPluginMutator } from '../plugins/is-plugin-mutator'
import { expandPaths } from './expand-paths'

/**
 * Paths and mutators of a listing.
 */
interface ListFileMutantsOptions {
  /**
   * Settings merged through the presets and the configuration.
   */
  settings: Readonly<PresetSettings>

  /**
   * Changed files by real absolute path, for a list with `--since`, which needs
   * no other file. Every file is listed when omitted, as a run needs, with
   * `--since` too.
   */
  changed?: ChangedLines['files']

  /**
   * Ids of every registered mutator, for the ignore comments.
   */
  knownMutatorIds: Set<string>

  /**
   * Mutators turned on, in rank order.
   */
  mutators: ActiveMutator[]

  /**
   * Whether every mutant gets the digest of its region for the verdict cache;
   * false when omitted.
   */
  regions?: boolean

  /**
   * Whether the candidates that were considered and not emitted are listed too.
   */
  skipped: boolean

  /**
   * Files and directories to list, as given on the command line.
   */
  paths: string[]

  /**
   * Directory that display paths are relative to.
   */
  root: string

  /**
   * Working directory the paths are relative to.
   */
  cwd: string
}

/**
 * Mutants of the listed files and the problems of their paths.
 */
interface ListedFileMutants {
  /**
   * Warnings about paths that were skipped, and about templates that are not
   * mutated because the compiler of their framework cannot be loaded.
   */
  diagnostics: Diagnostic[]

  /**
   * Results of every listed file, sorted by display path.
   */
  files: FileMutants[]
}

/**
 * Expands the paths of a run, reads every file and generates its mutants one
 * file at a time. A file that cannot be read is reported and the others are
 * still listed. The compilers of the templates of the listed components are
 * loaded first (see `loadTemplateCompilers`). When the changed files are given,
 * every path is still expanded, but the unchanged files are not read, so an id
 * that one of them shares with a changed file is not noticed. They are listed
 * all the same when the paths hold a component or two files with one display
 * path, or when a mutator of a plugin is on.
 *
 * @param options - Paths, working directory, root, mutators and changed files
 *   of the run.
 * @returns Mutants of every file read and warnings about skipped paths.
 * @throws Error - When paths are missing or hold no source file, or when two
 *   mutants of the files read share an id.
 */
export async function listFileMutants(
  options: ListFileMutantsOptions,
): Promise<ListedFileMutants> {
  let { knownMutatorIds, mutators, settings, changed, skipped, regions } =
    options
  let { files: expanded, diagnostics } = await expandPaths(
    options.paths,
    options.cwd,
    options.root,
  )
  let files = expanded
  /*
   * Compilers and mutators of plugins are not Mootant's code and may depend on
   * the files they saw before. Files whose names differ only in Unicode form
   * share a display path, and so mutant ids, which only a listing of both
   * notices.
   */
  if (
    changed !== undefined &&
    mutators.every(mutator => !isPluginMutator(mutator.id)) &&
    expanded.every(
      (listed, index) =>
        getComponentFramework(listed.file) === null &&
        listed.file !== expanded[index - 1]?.file,
    )
  ) {
    files = expanded.filter(listed => changed.has(listed.absolute))
  }

  let sources = await Promise.allSettled(
    files.map(listed => readFile(listed.absolute, 'utf8')),
  )
  let { diagnostics: warnings, compilers } = await loadTemplateCompilers(
    files.map(listed => listed.file),
    settings,
    options.root,
  )
  diagnostics.push(...warnings)

  let results = files.map((listed, index): FileMutants => {
    let read = sources[index]!
    if (read.status === 'rejected') {
      let { code } = read.reason as NodeJS.ErrnoException
      return {
        diagnostics: [
          {
            message: `Cannot read the file (${code}).`,
            code: 'read-error',
            file: listed.file,
            severity: 'error',
            column: null,
            line: null,
          },
        ],
        absolute: listed.absolute,
        file: listed.file,
        parsed: false,
        source: null,
        skipped: [],
        mutants: [],
      }
    }
    return {
      ...generateFileMutants({
        source: read.value,
        file: listed.file,
        knownMutatorIds,
        compilers,
        settings,
        mutators,
        skipped,
        regions,
      }),
      absolute: listed.absolute,
    }
  })

  assertUniqueIds(results)
  return { files: results, diagnostics }
}
