import { randomUUID } from 'node:crypto'

import type { MutantResult } from '../../types/run/mutant-result'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { RunResult } from '../../types/run/run-result'
import type { DryTest } from '../../types/adapter/dry-test'

import { compareCodeUnits } from '../../core/compare-code-units'
import { createDigest } from '../../core/cache/create-digest'
import { isInside } from './is-inside'

/**
 * Merges the result of a run the page of `mootant run --ui` started into the
 * result of the session, which the page shows. A run of folders and files
 * (`targets`) replaces every file under them with its mutants, verdicts, costs
 * and diagnostics, and a file there it no longer lists leaves the session. A
 * run of single mutants replaces their verdicts and adds its mutants to the
 * file, in the order of the listing, since the session may hold the file
 * without them; when the file has changed since the session read it, the run's
 * copy replaces the file and drops its other verdicts, whose positions no
 * longer match. The verdicts follow the files and their mutants, as those of a
 * run do, and the costs of the files stay while the files stay, by duration. A
 * test is the same in both when its project, file and name are, whatever its
 * id, since a runner may number tests by position: the verdicts the session
 * keeps name the run's id of such a test, and a test of the session alone gets
 * an id no test of the run has. The tests stay while a verdict names them or
 * the run had them; diagnostics of other files are kept, and diagnostics of the
 * run as a whole come from the run alone. The rest, such as the timings and the
 * runner, comes from the run, except the revision of `--since`, which belongs
 * to the session, and the hash of the configuration: when it changed and the
 * session keeps a file or a part of one, the result is of no one configuration,
 * and its hash is a new one that no other result has, until a run of the whole
 * scope replaces the session. Likewise, once ids picked the mutants of a run,
 * the result counts as filtered by id, and once a run was incremental, as
 * incremental, while the session keeps a file or a part of one.
 *
 * @param session - Result the page shows.
 * @param run - Result of the run that ended.
 * @param targets - Absolute paths of the folders and files the run listed, or
 *   null for a run of single mutants.
 * @returns Result the page shows next.
 */
export function mergeRunResult(
  session: RunResult,
  run: RunResult,
  targets: readonly string[] | null,
): RunResult {
  let kept = new Map(session.files.map(file => [file.file, file]))
  let replaced = new Set<string>()
  for (let file of session.files) {
    if (targets?.some(target => isInside(file.absolute, target))) {
      kept.delete(file.file)
      replaced.add(file.file)
    }
  }
  let order = new Map(run.listedIds.map((id, index) => [id, index]))
  for (let file of run.files) {
    let old = kept.get(file.file)
    if (targets || old?.source !== file.source) {
      kept.set(file.file, file)
      replaced.add(file.file)
    } else {
      let mutants = new Map(
        [...old.mutants, ...file.mutants].map(mutant => [mutant.id, mutant]),
      )
      kept.set(file.file, {
        ...file,
        mutants: [...mutants.values()].toSorted(
          (left, right) =>
            (order.get(left.id) ?? order.size) -
            (order.get(right.id) ?? order.size),
        ),
      })
    }
  }
  let files = [...kept.values()].toSorted((left, right) =>
    compareCodeUnits(left.file, right.file),
  )
  let renamed = renameTests(session.tests, run.tests)
  let verdicts = new Map(
    [
      ...session.results
        .filter(result => !replaced.has(result.mutant.file))
        .map(result => ({
          ...result,
          killedBy:
            result.killedBy === null ?
              null
            : (renamed.ids.get(result.killedBy) ?? null),
          coveredBy: result.coveredBy.map(id => renamed.ids.get(id)!),
        })),
      ...run.results,
    ].map((result): [string, MutantResult] => [result.mutant.id, result]),
  )
  let results = files.flatMap(file =>
    file.mutants.flatMap(mutant => verdicts.get(mutant.id) ?? []),
  )
  let touched = new Set([...replaced, ...run.files.map(file => file.file)])
  let named = new Set([
    ...results.flatMap(result => result.coveredBy),
    ...run.tests.map(test => test.id),
  ])
  for (let result of results) {
    if (result.killedBy !== null) {
      named.add(result.killedBy)
    }
  }
  let costs = new Map(
    [
      ...session.staticCost.filter(cost => !replaced.has(cost.file)),
      ...run.staticCost,
    ].map(cost => [cost.file, cost]),
  )
  let diagnostics = new Map(
    [
      ...session.diagnostics.filter(
        diagnostic =>
          diagnostic.file !== null &&
          kept.has(diagnostic.file) &&
          !touched.has(diagnostic.file),
      ),
      ...run.diagnostics,
    ].map((diagnostic): [string, Diagnostic] => [
      JSON.stringify(diagnostic),
      diagnostic,
    ]),
  )
  let combined = files.some(file => !replaced.has(file.file))
  let mixed = combined && session.configHash !== run.configHash
  return {
    ...run,
    staticCost: [...costs.values()]
      .filter(cost => kept.has(cost.file))
      .toSorted(
        (left, right) =>
          right.duration - left.duration ||
          compareCodeUnits(left.file, right.file),
      ),
    tests: [...renamed.tests, ...run.tests].filter(test => named.has(test.id)),
    filteredById: run.filteredById || (combined && session.filteredById),
    incremental: run.incremental || (combined && session.incremental),
    listedIds: [...new Set([...session.listedIds, ...run.listedIds])],
    configHash: mixed ? createDigest(randomUUID()) : run.configHash,
    diagnostics: [...diagnostics.values()],
    since: session.since,
    results,
    files,
  }
}

/**
 * Matches the tests of the session with those of a run by their project, file
 * and name, counting repeated names in order.
 *
 * @param session - Tests the page knows from earlier runs.
 * @param run - Tests the run that ended had.
 * @returns The id each test of the session goes by next, and the tests of the
 *   session that the run did not have, with ids no test of the run has.
 */
function renameTests(
  session: readonly DryTest[],
  run: readonly DryTest[],
): { ids: Map<string, string>; tests: DryTest[] } {
  let runKeys = identifyTests(run)
  let byKey = new Map(run.map((test, index) => [runKeys[index]!, test.id]))
  let taken = new Set(run.map(test => test.id))
  let ids = new Map<string, string>()
  let tests: DryTest[] = []
  for (let [index, key] of identifyTests(session).entries()) {
    let test = session[index]!
    let same = byKey.get(key)
    if (same === undefined) {
      let { id } = test
      for (let copy = 1; taken.has(id); copy += 1) {
        id = `${test.id}~${copy}`
      }
      taken.add(id)
      tests.push({ ...test, id })
      ids.set(test.id, id)
    } else {
      ids.set(test.id, same)
    }
  }
  return { tests, ids }
}

/**
 * Names each test by its project, file and name, and by how many tests before
 * it share them.
 *
 * @param tests - Tests in the order of their run.
 * @returns The name of each test.
 */
function identifyTests(tests: readonly DryTest[]): string[] {
  let seen = new Map<string, number>()
  return tests.map(test => {
    let base = JSON.stringify([test.project, test.file, test.name])
    let count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return `${base}#${count}`
  })
}
