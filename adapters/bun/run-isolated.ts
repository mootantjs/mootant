import type { ChildProcess } from 'node:child_process'

import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type {
  IsolatedUnit,
  IsolatedPlan,
} from '../../types/adapter/isolated-plan'
import type { BunOutcome } from './types/bun-outcome'
import type { BunHandle } from './types/bun-handle'

import { createSpareProcesses } from '../shared/create-spare-processes'
import { getDisplayPath } from '../../core/run/get-display-path'
import { shareDependencies } from '../shared/share-dependencies'
import { listTellingTries } from '../shared/list-telling-tries'
import { getUnitDeadline } from '../shared/get-unit-deadline'
import { buildIsolatedFacts } from './build-isolated-facts'
import { collectBunInputs } from './collect-bun-inputs'
import { startBunProcess } from './start-bun-process'
import { mapMutantFiles } from './map-mutant-files'
import { runInPool } from '../shared/run-in-pool'
import { runBunFile } from './run-bun-file'

/**
 * Test files whose last unit's processes outlived it or hung, and how many
 * units still to start must start a process of their own for that.
 */
interface Lingering {
  /**
   * Absolute paths of the test files whose next unit starts a process of its
   * own.
   */
  files: Set<string>

  /**
   * Units still to start that start a process of their own.
   */
  jobs: number
}

/**
 * Executes isolated units, each in a process of `bun test` of its own with its
 * mutant active from the start, with only the file of the mutant switched, with
 * its hit limit and a bail: once a test failed after the mutant was reached,
 * the tests that open later are skipped, unless the test file runs whole
 * (`BunDryFile.whole`) or the code changed files in the unit by then, since a
 * later test may put back what the next unit needs. A unit whose bail fired for
 * a test that no whole report calls failed, as one that only the mutant made
 * `test.failing`, runs again without one. The units run with the session's
 * processes at once but never two units of one test file at once, in plan order
 * per file (`runInPool`), unless the context allows parallel units, when every
 * unit has a key of its own. The switched files come from the plan of the
 * session's instrumented dry run.
 *
 * A unit runs in a spare process of its test file when one is ready
 * (`createSpareProcesses`), except right after a unit whose processes outlived
 * it or hung (`TestProcessOutcome.lingering`): the next unit to start, and the
 * next unit of the same test file, start a process of their own then, so what
 * those processes held is free for as long as a process takes to start, as
 * without spares. A unit whose spare ended before it began the unit runs again
 * in a process of its own. The spares no unit took stop once the run is over,
 * also after an error. A watchdog stops a unit past its timeout
 * (`getUnitDeadline`).
 *
 * Every unit with facts (`buildIsolatedFacts`) reports them, with the tries
 * that can change its verdict (`listTellingTries`), to the result and, as it
 * ends, to the context's `onUnitEnd`; a unit without facts is left out of the
 * result, which makes the core plan it once more, and reports only its end.
 * Units whose results mootant could not read are counted for one warning at the
 * end of the session (`describeOddUnits`).
 *
 * @param handle - Live session.
 * @param plan - Units to run.
 * @param onUnitFacts - Takes the final facts of a unit as it ends, if given.
 * @returns Facts of the units that have them.
 * @throws The reason of the context's signal once it aborted.
 */
export async function runIsolated(
  handle: BunHandle,
  plan: IsolatedPlan,
  onUnitFacts?: (facts: IsolatedFacts) => void,
): Promise<IsolatedResult> {
  let { context, state } = handle
  let statics = new Set(
    [...state.dry.values()].flatMap(({ entry }) => entry.covers),
  )
  let sources = mapMutantFiles(context.files)
  let keys = plan.units.map((unit, index) =>
    context.parallelUnits === true ? String(index) : unit.file,
  )
  let lingering: Lingering = { files: new Set(), jobs: 0 }
  let spares = createSpareProcesses(
    handle,
    plan.units.map((unit, index) => ({ key: keys[index]!, file: unit.file })),
    file => startBunProcess(handle, file),
  )
  let units: (IsolatedFacts | null)[]
  try {
    units = await runInPool(
      plan.units.map((unit, index) => ({
        run: async (): Promise<IsolatedFacts | null> => {
          let { mutant, file } = unit
          let dry = state.dry.get(file)!
          let fresh = lingering.jobs > 0 || lingering.files.has(file)
          lingering.jobs = Math.max(0, lingering.jobs - 1)
          let spare = spares.take(index, fresh)
          let input = {
            source: sources.get(mutant)!,
            bail: !dry.whole,
            lingering,
            unit,
          }
          let outcome = await runUnit(handle, { ...input, spare })
          if (
            spare !== null &&
            outcome.records.every(record => record.kind !== 'start')
          ) {
            spare = null
            outcome = await runUnit(handle, { ...input, spare })
          }
          let details = {
            isStatic: statics.has(mutant),
            quiet: dry.code === 0,
            source: input.source,
            root: context.root,
            unit: index,
            mutant,
            file,
          }
          let report = buildIsolatedFacts(outcome, {
            ...details,
            spare: spare !== null,
          })
          if (report.kind === 'rerun') {
            outcome = await runUnit(handle, {
              ...input,
              bail: false,
              spare: null,
            })
            report = buildIsolatedFacts(outcome, { ...details, spare: false })
          }
          let facts = report.kind === 'facts' ? report.facts : null
          if (facts !== null) {
            facts.tests = listTellingTries(facts)
            let inputs = collectBunInputs(handle, outcome.records, file)
            if (inputs !== null) {
              facts.inputs = {
                dependencies: shareDependencies(
                  inputs.dependencies,
                  dry.entry.dependencies,
                ),
                environment: inputs.environment,
              }
            }
          }
          if (report.kind === 'unreadable') {
            state.odd ??= {
              first: `${getDisplayPath(file, context.root)}: ${report.reason}`,
              count: 0,
            }
            state.odd.count += 1
          }
          context.onUnitEnd?.({ unit: index, ...(facts !== null && { facts }) })
          if (facts !== null) {
            onUnitFacts?.(facts)
          }
          return facts
        },
        key: keys[index]!,
      })),
      handle.workers,
    )
  } finally {
    spares.stop()
  }
  return { units: units.flatMap(facts => facts ?? []) }
}

/**
 * Runs the test process of an isolated unit (`runBunFile`), in a spare process
 * if one is given, stops it past the unit's timeout (`getUnitDeadline`), and
 * notes for the units that start next whether it outlived the unit or hung.
 *
 * @param handle - Live session.
 * @param input - Unit, how it runs and what earlier units left running.
 * @param input.lingering - Test files and units that must start a process of
 *   their own, updated in place.
 * @param input.spare - Spare process of the test file to run in, or null.
 * @param input.source - Absolute path of the file of the mutant.
 * @param input.bail - Whether tests after one that the mutant failed are
 *   skipped.
 * @param input.unit - Unit of the plan.
 * @returns What the process left behind.
 * @throws The reason of the context's signal once it aborted.
 */
async function runUnit(
  handle: BunHandle,
  input: {
    spare: ChildProcess | null
    lingering: Lingering
    unit: IsolatedUnit
    source: string
    bail: boolean
  },
): Promise<BunOutcome> {
  let { lingering, source, spare, bail, unit } = input
  let { mutant, limits, file } = unit
  let { state } = handle
  let outcome = await runBunFile(handle, {
    deadline: watch => getUnitDeadline(watch, limits.timeout),
    nodeTest: state.dry.get(file)!.nodeTest,
    ...(spare !== null && { spare }),
    hitLimit: limits.hitLimit,
    plan: state.plan!,
    mode: 'isolated',
    recorder: null,
    only: source,
    mutant,
    bail,
    file,
  })
  if (outcome.lingering) {
    lingering.files.add(file)
    lingering.jobs += 1
  } else {
    lingering.files.delete(file)
  }
  return outcome
}
