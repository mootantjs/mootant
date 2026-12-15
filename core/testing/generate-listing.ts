import type { LoadedCompilers } from '../parser/load-template-compilers'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { PreparedListing } from './prepare-listing'

import { generateFileMutants } from '../generate/generate-file-mutants'

/**
 * Generates the mutants of a prepared snippet as `mootant list` generates those
 * of a file. Its warnings include those about compilers that cannot be loaded
 * when the `templates` setting is on, since the compilers may have been loaded
 * whatever the setting says, to host the mutants. It fails on any error, such
 * as a parse error, a failing mutator or a text of a plugin mutator that does
 * not read as one expression where it stands. With the `templates` setting on,
 * a Svelte or Vue template that does not parse gives a `template-skipped`
 * warning, as in `mootant list`, and no error.
 *
 * @param listing - Snippet with its mutators and settings.
 * @param loaded - Compilers of the templates and the warnings about those that
 *   cannot be loaded.
 * @returns Mutants, skipped candidates and warnings of the snippet.
 * @throws Error - When the snippet has an error, with every error on a line of
 *   its own.
 */
export function generateListing(
  listing: PreparedListing,
  loaded: LoadedCompilers,
): Omit<FileMutants, 'absolute'> {
  let result = generateFileMutants({
    knownMutatorIds: listing.knownMutatorIds,
    compilers: loaded.compilers,
    mutators: listing.mutators,
    settings: listing.settings,
    skipped: listing.skipped,
    file: listing.filename,
    source: listing.code,
  })
  let errors = result.diagnostics.filter(
    diagnostic => diagnostic.severity === 'error',
  )
  if (errors.length > 0) {
    throw new Error(
      [
        `Cannot list every mutant of ${listing.filename}:`,
        ...errors.map(describeError),
      ].join('\n'),
    )
  }
  return {
    ...result,
    diagnostics: [
      ...(listing.settings.templates ? loaded.diagnostics : []),
      ...result.diagnostics,
    ],
  }
}

/**
 * Writes an error of a listing after its position, when it has one.
 *
 * @param diagnostic - Error of the listing.
 * @returns The message, after the line and column of the error.
 */
function describeError(diagnostic: Diagnostic): string {
  let { message, column, line } = diagnostic
  return line === null || column === null ?
      message
    : `${line}:${column}: ${message}`
}
