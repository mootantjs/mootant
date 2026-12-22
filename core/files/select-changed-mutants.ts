import type { SkippedMutant } from '../../types/mutant/skipped-mutant'
import type { FileMutants } from '../../types/mutant/file-mutants'
import type { ChangedLines } from '../../types/git/changed-lines'
import type { Mutant } from '../../types/mutant/mutant'

import { getSourcePosition } from '../text/get-source-position'
import { getGitLineStarts } from '../text/get-git-line-starts'
import { getMutantSite } from '../generate/get-mutant-site'

/**
 * Keeps the mutants on changed lines, for `--since`: only the files that
 * changed, with their diagnostics, and in them the mutants and skipped
 * candidates whose change spans a changed line, from its first line to its
 * last: the focus when they have one, such as an attribute that a change of a
 * JSX element removes, so a change elsewhere in that element does not select
 * it, and the whole range otherwise. A skipped candidate kept this way also
 * keeps the mutants it is left to, on whatever line (see `findJustifiers`), so
 * that a change skipped in favor of a mutant on an unchanged line is still
 * tested, as a run of every mutant tests it. Every mutant of a file git does
 * not track is kept. Lines are counted as git counts them, by line feeds only,
 * so a lone carriage return or a line separator in a string does not shift
 * them.
 *
 * @param files - Listed files with their skipped candidates.
 * @param changed - Changed lines by real absolute path.
 * @param skipped - Whether the skipped candidates are listed; when not, they
 *   only select the mutants they are left to and are dropped.
 * @returns The changed files with the mutants and skipped candidates kept.
 */
export function selectChangedMutants(
  files: FileMutants[],
  changed: ChangedLines['files'],
  skipped: boolean,
): FileMutants[] {
  return files.flatMap(file => {
    let lines = changed.get(file.absolute)
    if (lines === undefined) {
      return []
    }
    let { source } = file
    if (lines === 'all' || source === null) {
      return [skipped ? file : { ...file, skipped: [] }]
    }
    let changedLines = lines
    let lineStarts = getGitLineStarts(source)
    /**
     * Tells whether the change of a mutant or a skipped candidate spans a
     * changed line: its focus when it has one, else its range.
     *
     * @param entry - Mutant or skipped candidate.
     * @returns Whether a line of its change changed.
     */
    function isChanged(entry: SkippedMutant | Mutant): boolean {
      let { start, end } = entry.focus ?? entry
      let first = getSourcePosition(lineStarts, start).line
      let last = getSourcePosition(lineStarts, end).line
      for (let line = first; line <= last; line++) {
        if (changedLines.has(line)) {
          return true
        }
      }
      return false
    }
    let changedSkipped = file.skipped.filter(isChanged)
    let justifiers = findJustifiers(file, changedSkipped)
    return [
      {
        ...file,
        mutants: file.mutants.filter(
          mutant => isChanged(mutant) || justifiers.has(mutant),
        ),
        skipped: skipped ? changedSkipped : [],
      },
    ]
  })
}

/**
 * Finds the mutants that skipped candidates are left to. A skip names a listed
 * mutant by its id; otherwise it names a mutator and a place, where the mutant
 * stands (see `getMutantSite`) or where the range it replaces starts, as a skip
 * that a mutator returns names a mutant with a focus by the node it replaces,
 * and every mutant of that mutator there counts, since such a skip does not
 * tell which replacement it is left to, such as condition's `true` or `false`.
 * A skipped candidate of that mutator there, such as a duplicate or a change
 * left to yet another mutant, is followed in turn, on whatever line of the file
 * it is, until the chain ends at listed mutants or at a skip that names none.
 *
 * @param file - Listed file with every skipped candidate.
 * @param skipped - Skipped candidates whose mutants are sought.
 * @returns Listed mutants of the file that the skipped candidates are left to.
 */
function findJustifiers(
  file: FileMutants,
  skipped: readonly SkippedMutant[],
): Set<Mutant> {
  let byId = new Map(file.mutants.map(mutant => [mutant.id, mutant]))
  let bySite = new Map<string, (SkippedMutant | Mutant)[]>()
  for (let entry of [...file.mutants, ...file.skipped]) {
    let places = new Set([getMutantSite(entry), entry.start])
    for (let place of places) {
      let key = getSiteKey(entry.mutator, place)
      bySite.set(key, [...(bySite.get(key) ?? []), entry])
    }
  }
  let found = new Set<Mutant>()
  let followed = new Set(skipped)
  let pending = [...skipped]
  while (pending.length > 0) {
    let { by } = pending.pop()!
    if (by !== null && by.id !== null) {
      found.add(byId.get(by.id)!)
    } else if (by !== null) {
      let named = bySite.get(getSiteKey(by.mutator, by.start))
      if (named) {
        for (let entry of named) {
          if ('id' in entry) {
            found.add(entry)
          } else if (!followed.has(entry)) {
            followed.add(entry)
            pending.push(entry)
          }
        }
      }
    }
  }
  return found
}

/**
 * Keys a place of a mutator.
 *
 * @param mutator - Id of the mutator.
 * @param site - Offset where the mutant is placed.
 * @returns Key of the mutator at the place.
 */
function getSiteKey(mutator: string, site: number): string {
  return `${site} ${mutator}`
}
