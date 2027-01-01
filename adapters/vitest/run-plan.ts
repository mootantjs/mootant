import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import type { IsolatedUnit } from '../../types/adapter/isolated-plan'
import type { UnitOutcome, UnitRecords } from './types/unit-outcome'
import type { VitestHandle } from './types/vitest-session-state'
import type { BatchUnit } from '../../types/adapter/batch-plan'
import type { StrayDecisions } from './types/stray-decisions'
import type { VitestHeartbeat } from './types/vitest-worker'
import type { UnitEnd } from '../../types/adapter/unit-end'

import { resetRunDirectory } from './reset-run-directory'
import { runSpecifications } from './run-specifications'
import { watchHeartbeats } from './watch-heartbeats'
import { readOutRecords } from './read-out-records'
import { stopHungWorker } from './stop-hung-worker'
import { writePlanFiles } from './write-plan-files'
import { watchUnitEnds } from './watch-unit-ends'

/**
 * Runs the units of a batch or isolated plan in one Vitest run: writes the plan
 * files, creates one specification per unit in the unit's project, and stops
 * hung workers and counts finished units while the run goes on. Several workers
 * may get the same test file; each claims the next unit of the file and waits
 * until the unit before it finished (`waitForTurn`), so a test file never runs
 * twice at once, unless an isolated run has parallel units, whose units of one
 * test file start at once. A concurrency lowers every project's `maxWorkers`
 * for this run. A unit counts as finished when its worker marks it done or,
 * once the run is over, when a worker claimed it and died or was stopped before
 * it could, so the progress reaches the number of units that ran. The context's
 * `onUnitEnd` gets the index of each finished unit and, for a unit its worker
 * marked done, what `describe` tells of it. `settle` gets that too, with the
 * records, and ends before the run does; its error is left to the read after
 * the run, which meets it again. The read as a unit ends and those after the
 * run share their decisions of the unhandled errors, so each error is decided
 * once (`StrayDecisions`).
 *
 * @param handle - Live Vitest instance of the session.
 * @param plan - Kind of the run, units in plan order and the most units at
 *   once, if lowered.
 * @param plan.mode - Kind of the run.
 * @param plan.units - Units in plan order.
 * @param plan.concurrency - Most units at once, or undefined to keep the
 *   setting.
 * @param plan.describe - Tells of a unit its worker marked done.
 * @param plan.settle - Takes that with the records of the unit, if given.
 * @returns What each unit left behind, in plan order, and the first unhandled
 *   error of the run, or null.
 */
export async function runPlan<End extends UnitEnd>(
  handle: VitestHandle,
  plan: {
    settle?(end: End, records: UnitRecords['records']): Promise<void>
    describe(unit: number, ended: UnitRecords): End
    units: readonly (IsolatedUnit | BatchUnit)[]
    mode: 'isolated' | 'batch'
    concurrency?: number
  },
): Promise<{ units: UnitOutcome[]; error: string | null }> {
  let { units, mode } = plan
  let { vitest } = handle
  let directory = handle.context.workDirectory
  resetRunDirectory(directory)
  handle.state.spawns.clear()
  let names = await writePlanFiles(directory, units, handle.state.whole)
  let specifications = units.map(unit =>
    vitest.getProjectByName(unit.project).createSpecification(unit.file),
  )
  let settings = vitest.projects.map(project => project.config)
  let maxWorkers = settings.map(config => config.maxWorkers)
  if (plan.concurrency !== undefined) {
    for (let config of settings) {
      config.maxWorkers = Math.min(config.maxWorkers, plan.concurrency)
    }
  }
  let hung = new Map<number, VitestHeartbeat>()
  let watch = watchHeartbeats(directory, async beat => {
    if (await stopHungWorker(beat.pid, handle.state.pool)) {
      hung.set(beat.unit, beat)
    }
  })
  let { onUnitEnd } = handle.context
  let decisions: StrayDecisions = new Map()
  let indexes = new Map(names.map((name, index) => [name, index]))
  let settling: Promise<void>[] = []
  /**
   * Hands a unit its worker marked done to `settle`.
   *
   * @param end - What `describe` told of the unit.
   * @param records - Records of the unit.
   */
  async function settle(
    end: End,
    records: UnitRecords['records'],
  ): Promise<void> {
    try {
      await plan.settle?.(end, records)
    } catch {}
  }
  let ends = watchUnitEnds(
    directory,
    handle.state.pool,
    onUnitEnd === undefined && plan.settle === undefined ?
      undefined
    : name => {
        let unit = indexes.get(name)!
        let records = readOutRecords(
          vitest,
          path.join(directory, 'out', `${name}.jsonl`),
          decisions,
        )
        let end = plan.describe(unit, {
          pid: Number(
            readFileSync(path.join(directory, 'claim', name), 'utf8'),
          ),
          hung: null,
          records,
        })
        onUnitEnd?.(end)
        settling.push(settle(end, records))
      },
  )
  let done: ReadonlySet<string>
  let error: string | null
  try {
    error = await runSpecifications(
      handle,
      { timeouts: null, repeat: false, mode },
      specifications,
    )
  } finally {
    done = ends.stop()
    await watch.stop()
    await Promise.all(settling)
    for (let [index, config] of settings.entries()) {
      config.maxWorkers = maxWorkers[index]!
    }
  }
  let written = new Set(readdirSync(path.join(directory, 'out')))
  let claims = new Set(readdirSync(path.join(directory, 'claim')))
  for (let [unit, name] of names.entries()) {
    if (claims.has(name) && !done.has(name)) {
      onUnitEnd?.({ unit })
    }
  }
  return {
    units: names.map((name, index) => {
      let claimed = claims.has(name)
      let out = `${name}.jsonl`
      return {
        readRecords: () =>
          written.has(out) ?
            readOutRecords(vitest, path.join(directory, 'out', out), decisions)
          : [],
        pid:
          claimed ?
            Number(readFileSync(path.join(directory, 'claim', name), 'utf8'))
          : null,
        hung: hung.get(index) ?? null,
        claimed,
      }
    }),
    error,
  }
}
