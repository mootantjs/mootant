import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { setTimeout } from 'node:timers/promises'
import { writeFile } from 'node:fs/promises'
import { fork } from 'node:child_process'
import path from 'node:path'

import type { UnitOutcome } from '../../../adapters/jest/types/unit-outcome'

import { runJestBothWays } from '../../helpers/run-jest-both-ways'
import { runOnWorker } from '../../../adapters/jest/run-on-worker'
import { createJestScope } from '../../helpers/create-jest-scope'
import { classifyVerdict } from '../../helpers/classify-verdict'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { getJestMajors } from '../../helpers/get-jest-majors'
import { jestAdapter } from '../../../adapters/jest/index'
import { runMutants } from '../../../core/run-mutants'
import { isAlive } from '../../helpers/is-alive'

vi.mock(import('node:child_process'), async importOriginal => {
  let actual = await importOriginal()
  return { ...actual, fork: vi.fn(actual.fork) as typeof actual.fork }
})

vi.mock(
  import('../../../adapters/jest/run-on-worker'),
  async importOriginal => {
    let actual = await importOriginal()
    return { runOnWorker: vi.fn(actual.runOnWorker) }
  },
)

/**
 * A run of a test file on a worker, after the dry run.
 */
interface WorkerRun {
  /**
   * Mutant of the unit, or null for a check without one.
   */
  mutant: string | null

  /**
   * Id of the project.
   */
  project: string

  /**
   * Absolute path of the test file.
   */
  file: string

  /**
   * Number of the slot.
   */
  slot: number

  /**
   * Epoch milliseconds of the first record of the worker.
   */
  from: number

  /**
   * Epoch milliseconds of its last record.
   */
  to: number
}

/**
 * Copies of fixtures of the current test, which `cleanUp` removes.
 */
let { clearVariables, createProject, listForked, cleanUp } = createJestScope()

/**
 * Lists the runs of units and checks of the current test, by the clock of the
 * workers.
 *
 * @returns The runs in the order they were sent.
 */
async function listRuns(): Promise<WorkerRun[]> {
  let { results, calls } = vi.mocked(runOnWorker).mock
  let outcomes = await Promise.all(
    results.map(({ value }) => value as Promise<UnitOutcome>),
  )
  let runs = calls.map(([, slot, { unit }], index) => {
    let times = outcomes[index]!.records.map(({ time }) => time)
    return {
      from: Math.min(...times),
      to: Math.max(...times),
      project: unit.project,
      mutant: unit.mutant,
      slot: slot.index,
      file: unit.file,
    }
  })
  return runs.slice(runs.findIndex(({ mutant }) => mutant !== null))
}

/**
 * Lists the runs of a test file that began while another run of it went on.
 *
 * @param runs - Runs of the current test.
 * @returns The runs that overlap an earlier one of the same file.
 */
function listOverlaps(runs: readonly WorkerRun[]): WorkerRun[] {
  return runs.filter((run, index) =>
    runs.some(
      (other, place) =>
        place !== index &&
        other.file === run.file &&
        other.from <= run.from &&
        run.from < other.to,
    ),
  )
}

/**
 * Lists what each slot ran with a mutant or without, by project and test file.
 *
 * @param runs - Runs of the current test.
 * @param checks - Whether to list the checks instead of the units.
 * @returns Slot, project and file of the runs, each once, sorted.
 */
function listPlaces(runs: readonly WorkerRun[], checks: boolean): string[] {
  let places = runs
    .filter(({ mutant }) => (mutant === null) === checks)
    .map(({ project, slot, file }) => [slot, project, file].join(' '))
  return [...new Set(places)].toSorted()
}

/**
 * Counts the distinct values the runs have for a property.
 *
 * @param runs - Runs of the current test.
 * @param key - Name of the property.
 * @returns How many different values it has.
 */
function countDistinct(
  runs: readonly WorkerRun[],
  key: 'project' | 'file' | 'slot',
): number {
  let values = new Set(runs.map(run => run[key]))
  return values.size
}

describe('jestAdapter', () => {
  describe.each(getJestMajors())(
    'parallel units on Jest %i',
    { timeout: 180_000 },
    major => {
      beforeEach(() => {
        vi.mocked(runOnWorker).mockReset()
        clearVariables()
      })

      afterEach(cleanUp)

      it('run one test file for two mutants at once, each on a new worker, with the verdicts of plain runs', async () => {
        let { original, result, rows } = await runJestBothWays(
          await createProject('at-once', major),
          { adapter: jestAdapter({ freshWorkers: true }), parallelUnits: true },
        )
        let runs = await listRuns()

        expect(original).toBe(true)
        expect(countDistinct(runs, 'slot')).toBe(2)
        expect(result.parallelUnits).toBe(true)
        expect(result.diagnostics).toStrictEqual([])
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(new Set(rows.map(row => row.reference))).toStrictEqual(
          new Set(['survived', 'killed']),
        )
        expect(result.results.map(({ cause }) => cause)).toContain('crash')
        expect(listPlaces(runs, true)).toStrictEqual(listPlaces(runs, false))
        expect(vi.mocked(fork).mock.calls).toHaveLength(
          1 + vi.mocked(runOnWorker).mock.calls.length,
        )
        expect(listForked().filter(pid => isAlive(pid))).toStrictEqual([])
      })

      it('run units of one test file at the same time by the clock of its workers', async () => {
        await runMutants({
          builtIns: createBuiltIns('jest', jestAdapter({ freshWorkers: true })),
          cwd: await createProject('at-once', major),
          paths: ['src/label.js'],
          parallelUnits: true,
          concurrency: 2,
          cache: false,
        })
        let runs = await listRuns()

        expect(countDistinct(runs, 'file')).toBe(1)
        expect(listOverlaps(runs)).not.toStrictEqual([])
        expect(countDistinct(runs, 'slot')).toBe(2)
      })

      it.each([
        {
          reason: 'the run asks for none',
          parallelUnits: false,
          freshWorkers: true,
          concurrency: 2,
        },
        {
          reason: 'there is one slot',
          parallelUnits: true,
          freshWorkers: true,
          concurrency: 1,
        },
        {
          reason: 'workers stay warm, whatever a wrapper of the adapter says',
          freshWorkers: false,
          parallelUnits: true,
          concurrency: 2,
        },
      ])(
        'keep to one unit of a test file at a time when $reason',
        async ({ parallelUnits, freshWorkers, concurrency }) => {
          await runMutants({
            builtIns: createBuiltIns('jest', {
              ...jestAdapter({ freshWorkers }),
              parallelUnits: true,
            }),
            cwd: await createProject('at-once', major),
            paths: ['src/label.js'],
            parallelUnits,
            cache: false,
            concurrency,
          })
          let runs = await listRuns()

          expect(runs.length).toBeGreaterThan(2)
          expect(listOverlaps(runs)).toStrictEqual([])
          expect(countDistinct(runs, 'slot')).toBe(1)
        },
      )

      it('take back what a test file gave on every slot once a check of it fails on one, and run it alone from then on', async () => {
        let root = await createProject('at-once', major)
        let failing = -1
        let run = vi.mocked(runOnWorker).getMockImplementation()!
        vi.mocked(runOnWorker).mockImplementation(async (pool, slot, input) => {
          let { calls } = vi.mocked(runOnWorker).mock
          let units = calls.filter(([, , { unit }]) => unit.mutant !== null)
          if (
            failing === -1 &&
            units.length > 0 &&
            input.unit.mutant === null
          ) {
            failing = calls.length - 1
            await writeFile(path.join(root, `test/taken-${slot.index}`), '')
          }
          return run(pool, slot, input)
        })
        let { result, rows } = await runJestBothWays(root, {
          adapter: jestAdapter({ freshWorkers: true }),
          paths: ['src/fee.js'],
          parallelUnits: true,
        })
        let sent = vi
          .mocked(runOnWorker)
          .mock.calls.map(([, , { unit }]) => unit.mutant)
        let first = new Set(
          sent.slice(0, failing).filter(mutant => mutant !== null),
        )
        let runs = await listRuns()
        let dry = sent.length - runs.length
        let rerun = runs.findIndex(
          ({ mutant }, index) => index + dry > failing && mutant !== null,
        )

        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual([])
        expect(
          new Set(runs.slice(rerun).map(({ mutant }) => mutant)),
        ).toStrictEqual(new Set([...first, null]))
        expect(listOverlaps(runs.slice(rerun))).toStrictEqual([])
      })

      it('run a test file of two projects for both, and check both without mutants', async () => {
        let root = await createProject('projects', major)
        let [serial, parallel] = [
          await runMutants({
            builtIns: createBuiltIns(
              'jest',
              jestAdapter({ freshWorkers: true }),
            ),
            paths: ['src/title.js'],
            concurrency: 2,
            cache: false,
            cwd: root,
          }),
          await runMutants({
            builtIns: createBuiltIns(
              'jest',
              jestAdapter({ freshWorkers: true }),
            ),
            paths: ['src/title.js'],
            parallelUnits: true,
            concurrency: 2,
            cache: false,
            cwd: root,
          }),
        ]
        let runs = await listRuns()

        expect(parallel.results.map(classifyVerdict)).toStrictEqual(
          serial.results.map(classifyVerdict),
        )
        expect(parallel.results.map(({ killedBy }) => killedBy)).toStrictEqual(
          serial.results.map(({ killedBy }) => killedBy),
        )
        expect(countDistinct(runs, 'project')).toBe(2)
      })

      it('stop on an interrupt while two units run, and leave no process', async () => {
        let controller = new AbortController()
        let reason = new Error('interrupted')
        let run = vi.mocked(runOnWorker).getMockImplementation()!
        let running = 0
        vi.mocked(runOnWorker).mockImplementation(async (pool, slot, input) => {
          running += Number(input.unit.mutant !== null)
          let outcome = run(pool, slot, input)
          if (running === 2) {
            controller.abort(reason)
          }
          return outcome
        })

        await expect(
          runMutants({
            builtIns: createBuiltIns(
              'jest',
              jestAdapter({ freshWorkers: true }),
            ),
            cwd: await createProject('at-once', major),
            signal: controller.signal,
            paths: ['src/label.js'],
            parallelUnits: true,
            concurrency: 2,
            cache: false,
          }),
        ).rejects.toBe(reason)
        expect(running).toBe(2)
        expect(listForked().filter(pid => isAlive(pid))).toStrictEqual([])
      })

      it('share no cached verdict with runs without them, in either direction', async () => {
        let root = await createProject('at-once', major)
        /**
         * A file modified in the millisecond a run starts counts as changed
         * during it.
         */
        await setTimeout(5)

        /**
         * Runs the mutants with the cache.
         *
         * @param parallelUnits - Whether the run asks for parallel units.
         * @returns Number of units that ran.
         */
        async function countUnits(parallelUnits: boolean): Promise<number> {
          vi.mocked(runOnWorker).mockClear()
          await runMutants({
            builtIns: createBuiltIns(
              'jest',
              jestAdapter({ freshWorkers: true }),
            ),
            paths: ['src/label.js'],
            concurrency: 2,
            parallelUnits,
            cache: true,
            cwd: root,
          })
          return vi
            .mocked(runOnWorker)
            .mock.calls.filter(([, , { unit }]) => unit.mutant !== null).length
        }

        let serial = await countUnits(false)

        expect(serial).toBeGreaterThan(0)
        await expect(countUnits(false)).resolves.toBe(0)
        await expect(countUnits(true)).resolves.toBe(serial)
        await expect(countUnits(true)).resolves.toBe(0)
        await expect(countUnits(false)).resolves.toBe(serial)
      })
    },
  )
})
