import type { TemplateCompilers } from '../../types/source/template-compilers'
import type { Mutant } from '../../types/mutant/mutant'

import { getSourcePosition } from '../text/get-source-position'
import { getLineStarts } from '../text/get-line-starts'
import { switchFile } from '../instrument/switch-file'

/**
 * Listed snippet whose mutants are hosted.
 */
interface HostedListing {
  /**
   * Mutants of the snippet, pending and ignored.
   */
  mutants: readonly Mutant[]

  /**
   * Text of the snippet.
   */
  source: string

  /**
   * Name of the snippet, whose extension selects the language.
   */
  file: string
}

/**
 * Checks that `mootant run` can host the pending mutants of a listing: that
 * their switched file builds, parses as the snippet does and, for a Svelte or
 * Vue component whose compiler is loaded, compiles (see `switchFile`). A file
 * that cannot be hosted leaves every mutant of the file untested, so the check
 * names each mutant that cannot be hosted alone.
 *
 * @param listing - Text, name and mutants of the snippet.
 * @param compilers - Compilers of the project; a compiler that is null does not
 *   check its components.
 * @throws Error - When the pending mutants cannot be hosted, with every mutant
 *   that cannot be hosted alone on a line of its own, or with the problem of
 *   the file when each can.
 */
export function assertHostedMutants(
  listing: HostedListing,
  compilers: TemplateCompilers,
): void {
  let { mutants, source, file } = listing
  let pending = mutants.filter(mutant => mutant.status === 'Pending')
  if (pending.length === 0) {
    return
  }
  let problem = readHostingProblem(listing, pending, compilers)
  if (problem === null) {
    return
  }
  let lineStarts = getLineStarts(source)
  let failures = pending.flatMap(mutant => {
    let alone = readHostingProblem(listing, [mutant], compilers)
    if (alone === null) {
      return []
    }
    let { column, line } = getSourcePosition(lineStarts, mutant.start)
    let original = source.slice(mutant.start, mutant.end)
    return [
      `${line}:${column}: ${mutant.mutator} replaces ${JSON.stringify(original)} with ${JSON.stringify(mutant.replacement)}. ${alone}`,
    ]
  })
  throw new Error(
    [
      `Cannot host the mutants of ${file}:`,
      ...(failures.length > 0 ? failures : [problem]),
    ].join('\n'),
  )
}

/**
 * Tells why some mutants of a snippet cannot be hosted together.
 *
 * @param listing - Text and name of the snippet.
 * @param mutants - Pending mutants to host.
 * @param compilers - Compilers of the project.
 * @returns The message of the problem, or null when the mutants can be hosted.
 */
function readHostingProblem(
  listing: HostedListing,
  mutants: readonly Mutant[],
  compilers: TemplateCompilers,
): string | null {
  try {
    switchFile(
      { source: listing.source, file: listing.file, mutants },
      compilers,
    )
    return null
  } catch (error) {
    return (error as Error).message
  }
}
