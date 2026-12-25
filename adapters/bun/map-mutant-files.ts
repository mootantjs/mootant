import type { SwitchedFile } from '../../types/adapter/switched-file'

/**
 * Id of a mutant as switched code names it, in the quotes of a script or of the
 * template of a component.
 */
const MUTANT_ID = /(?<quote>["`])(?<id>[\da-z]{12})\k<quote>/gu

/**
 * Finds the source file of each mutant from the switched texts, as the core
 * hands out no list. Another short string of the code can look like an id; no
 * mutant has it.
 *
 * @param files - Switched files.
 * @returns Absolute paths of the files by the ids of their mutants.
 */
export function mapMutantFiles(
  files: readonly SwitchedFile[],
): Map<string, string> {
  return new Map(
    files.flatMap(({ switched, file }) =>
      Array.from(
        switched.matchAll(MUTANT_ID),
        ({ groups }): [string, string] => [groups!['id']!, file],
      ),
    ),
  )
}
