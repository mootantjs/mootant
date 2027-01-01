import { writeFile, readFile, mkdir, rm } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { RunReportMutant, RunReport } from '../../types/report/run-report'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { TestAdapter } from '../../types/adapter/test-adapter'
import type { MutantResult } from '../../types/run/mutant-result'
import type { RunResult } from '../../types/run/run-result'
import type { Mutant } from '../../types/mutant/mutant'

import { formatRunReport } from '../../cli/report/format-run-report'
import { buildRunReport } from '../../cli/report/build-run-report'
import { compareCodeUnits } from '../../core/compare-code-units'
import { copyContractFixture } from './copy-contract-fixture'
import { interruptHungUnit } from './interrupt-hung-unit'
import { listMutants } from '../../core/list-mutants'
import { createTextStyle } from './create-text-style'
import { runMutants } from '../../core/run-mutants'
import { createBuiltIns } from './create-built-ins'
import { shortenDryRuns } from './shorten-dry-runs'
import { describeMutant } from './describe-mutant'
import { recordAdapter } from './record-adapter'
import { runReference } from './run-reference'
import { runBothWays } from './run-both-ways'
import { findResult } from './find-result'

/**
 * Test files of the run that compares verdicts with the plain test runner.
 */
const MAIN_TESTS = ['price', 'guard', 'schema', 'store']

/**
 * Sources those test files reach.
 */
const MAIN_SOURCES = MAIN_TESTS.map(name => `src/${name}.js`)

/**
 * What each scenario of the contract suite looks at, by scenario.
 */
interface ContractObservations {
  /**
   * The hung workers of the dry run of a test that waits longer than the budget
   * of a try, within its own timeout, the error of the run, and the tests of
   * the first dry run with whether their first try failed and reached the
   * mutant of the run.
   */
  'own-timeout'(): Promise<{
    hung: { budget: string | null; name: string | null; file: string }[]
    tests: { covered: boolean; failed: boolean; name: string }[]
    error: string | null
  }>

  /**
   * The mutant that a process kill ends once in a test that reaches it, which
   * survives a run without the kill, with whether the kill happened and how
   * each unit of the mutant ended, in run order: `crash` or `hang` when it did
   * not complete, `complete`, or `no facts` when the adapter gave none.
   */
  'crash-once'(): Promise<
    {
      attempts: ('no facts' | 'complete' | 'crash' | 'hang')[]
      killed: boolean
    } & Pick<MutantResult, 'status' | 'cause'>
  >

  /**
   * The mutant that fails a test file as it loads, with the distinct load facts
   * of its units.
   */
  'load-error'(): Promise<
    {
      incomplete: IsolatedFacts['incomplete'][]
      loadErrors: (string | null)[]
    } & Verdict
  >

  /**
   * The mutant that ends its test process, with the distinct `incomplete` facts
   * of its units.
   */
  crash(): Promise<
    {
      incomplete: IsolatedFacts['incomplete'][]
    } & Pick<MutantResult, 'status' | 'cause'>
  >

  /**
   * The mutant that loops forever, with the distinct `incomplete` facts of its
   * units and whether a `worker-hang` warning names it.
   */
  hang(): Promise<
    {
      incomplete: IsolatedFacts['incomplete'][]
      warned: boolean
    } & Verdict
  >

  /**
   * Runs of the mutants of `src/store.js` in one copy, each with an adapter of
   * its own whose options pick the test file: one with `test/store.test.js` and
   * one with `test/quick.test.js`, which misses a mutant, without the cache,
   * then five with the cache, in a row: twice with the first file, twice with
   * the second, then with the first again.
   */
  'other-options'(): Promise<{
    cached: ReportedRun[]
    quick: ReportedRun
    store: ReportedRun
  }>

  /**
   * Files `listTestFiles` gave, test and setup files the run left out of
   * mutation, and mutants it ran in test files.
   */
  'setup-files'(): Promise<{
    excluded: string[]
    mutated: string[]
    listed: string[]
  }>

  /**
   * Statuses of the mutants of `src/price.js`, by replacement, one of which
   * makes a test open a file for reading and appending, which the test takes
   * away while it is empty: of a run with the cache while the file is missing,
   * then, once the file is there, of one with the cache and one without it.
   */
  'missing-file'(): Promise<
    Record<'missing' | 'fresh' | 'there', Record<string, string>>
  >

  /**
   * Mutants of the printed full report of a run on a test file whose test names
   * come in part from the sources, and `ContractSetup.keepsTestIds`.
   */
  'renamed-tests'(): Promise<{
    mutants: RunReportMutant[]
    keepsTestIds: boolean
  }>

  /**
   * Facts of the units of each isolated run that came while it went on, in plan
   * order, and those of its result.
   */
  'unit-facts'(): Promise<
    { finished: IsolatedFacts[]; result: IsolatedFacts[] }[]
  >

  /**
   * Statuses of the mutants of `src/price.js`, by replacement, one of which
   * makes a test write a file that must be missing, take it away again, and
   * read the one that is there only when the write failed: of a run with the
   * cache and one without it, in one copy, for the file missing, there with
   * another text than the test wants, and then with the text it wants.
   */
  'refused-write'(): Promise<
    Record<'cached' | 'fresh', Record<string, string>>[]
  >

  /**
   * Verdicts of runs on a test file whose last test removes a file, one that a
   * suite hook made and one that only a mutant makes, next to those by hand,
   * and whether the file is left; with a batch mode, of runs in fast mode too.
   */
  'clean-up'(): Promise<(Pick<BothWays, 'rows'> & { left: boolean })[]>

  /**
   * Test files of the isolated units that gave a list of their own although all
   * of it is in that of the dry run, and how many units gave the very list of
   * the dry run.
   */
  'read-lists'(): Promise<{ copies: string[]; shared: number }>

  /**
   * Lines of the lock log where a unit of a test file started while another one
   * held its lock, in runs without parallel units, and whether units took the
   * lock in each run besides its dry run, which takes it once.
   */
  'file-lock'(): Promise<{ overlaps: string[]; held: boolean }>

  /**
   * Plan and result of each batch run, with the facts of its units that came
   * while it went on.
   */
  'batch-facts'(): Promise<RecordedRun['record']['batches']>

  /**
   * How a run aborted while a unit loops forever ended and what it left.
   */
  interrupt(): ReturnType<typeof interruptHungUnit>

  /**
   * The mutant that keeps a suite hook past its own timeout, with the distinct
   * hook facts of its units.
   */
  'hook-timeout'(): Promise<HookFacts & Verdict>

  /**
   * The mutant that fails a suite hook, with the distinct hook facts of its
   * units.
   */
  'hook-error'(): Promise<HookFacts & Verdict>

  /**
   * Coverage of the dry runs.
   */
  'dry-coverage'(): Promise<DryCoverage>

  /**
   * Verdicts of a run with parallel units next to those by hand.
   */
  'parallel-units'(): Promise<BothWays>

  /**
   * Verdicts of a run next to those by hand.
   */
  verdicts(): Promise<BothWays>

  /**
   * Verdicts of a run in fast mode next to those by hand.
   */
  fast(): Promise<BothWays>
}

/**
 * How a test runner runs the contract fixture.
 */
interface ContractSetup {
  /**
   * Tells how a plain run of the test runner goes in a copy: the binary, that
   * of Node.js unless given, its arguments before the test files and the time
   * limit.
   *
   * @param root - Root of the copy.
   * @returns Settings of `runReference`.
   */
  reference(root: string): { timeout: number; binary?: string; args: string[] }

  /**
   * Creates the adapter of a run with options that run only one test file.
   *
   * @param name - Name of the test file, such as `quick` for
   *   `test/quick.test.js`.
   */
  createFileAdapter(name: string): TestAdapter

  /**
   * Creates the adapter of the run with parallel units, for an adapter that has
   * them only with some options; `createAdapter` when omitted.
   */
  createParallelAdapter?(): TestAdapter

  /**
   * Packages of the copies, as `copyContractFixture` takes them.
   */
  packages?: Record<string, string>

  /**
   * Creates the adapter of a run.
   */
  createAdapter(): TestAdapter

  /**
   * Whether a test keeps its id when a mutant changes its name. It does not
   * when omitted, as most adapters make ids of names.
   */
  keepsTestIds?: boolean

  /**
   * Folder of the test runner in the contract fixture.
   */
  variant: string
}

/**
 * What the report of a run tells, and whether the run started the test runner.
 */
interface ReportedRun {
  /**
   * Every mutant of the report with its verdict.
   */
  mutants: Pick<RunReportMutant, 'killedIn' | 'status' | 'id'>[]

  /**
   * Total score, or null.
   */
  score: number | null

  /**
   * Whether the adapter started a session.
   */
  started: boolean

  /**
   * Whether the run passed, so the exit code of the command is 0.
   */
  passed: boolean
}

/**
 * Tests and test files of the dry runs, with the mutants each one covered.
 */
interface DryCoverage {
  /**
   * Tests by file and full name, with the mutants of their first try.
   */
  tests: { covers: string[]; name: string; file: string }[]

  /**
   * Test files, with the mutants they covered outside tries.
   */
  files: { covers: string[]; file: string }[]
}

/**
 * Distinct suite hook facts of the units of a mutant and the tests they tried,
 * in run order.
 */
interface HookFacts {
  /**
   * Values of `IsolatedFacts.hookError`.
   */
  hookErrors: (string | null)[]

  /**
   * Values of `IsolatedFacts.timedOut`.
   */
  timedOut: boolean[]

  /**
   * Names of the tests with tries in `IsolatedFacts.tests`.
   */
  tried: string[]
}

/**
 * A run of mootant on a copy, with what its adapter recorded.
 */
interface RecordedRun {
  /**
   * What the adapter was given and gave.
   */
  record: ReturnType<typeof recordAdapter>['record']

  /**
   * Verdicts, tests and diagnostics of the run.
   */
  result: RunResult

  /**
   * Root of the copy.
   */
  root: string
}

/**
 * Verdict of one mutant.
 */
interface Verdict extends Pick<MutantResult, 'message' | 'status' | 'cause'> {
  /**
   * Full name of the test that decided the verdict, or null.
   */
  killedBy: string | null
}

/**
 * Verdicts of a run next to the verdicts by hand.
 */
type BothWays = Awaited<ReturnType<typeof runBothWays>>

/**
 * Prepares the runs of the contract suite of one test runner, each on its own
 * copy of the contract fixture, but for those of `other-options`, which share
 * one, and each started on first use, and reads from them what each scenario
 * looks at. Scenarios that share a run share one call of it, and every scenario
 * reads its run once.
 *
 * @param setup - How the test runner runs the fixture.
 * @returns A function per scenario that gives what the scenario looks at, and a
 *   function that removes the copies.
 */
export function observeContract(
  setup: ContractSetup,
): { cleanUp(): Promise<void> } & ContractObservations {
  let { batch } = setup.createAdapter()
  let copies: string[] = []

  /**
   * Copies the fixture with some of its test files for one run, and notes the
   * copy for `cleanUp`.
   *
   * @param tests - Test files to keep by name.
   * @param config - Mootant configuration of the copy, if any.
   * @returns Real path of the copy.
   */
  async function copy(tests: string[], config?: object): Promise<string> {
    let root = await copyContractFixture({
      packages: setup.packages,
      variant: setup.variant,
      config,
      tests,
    })
    copies.push(root)
    return root
  }

  /**
   * Runs mutants of a copy with a recording adapter.
   *
   * @param root - Root of the copy.
   * @param options - Paths of the run and, optionally, its mutants, threshold
   *   and whether it uses the cache, which it does not when omitted.
   * @param recorded - Recording adapter and its record.
   * @returns The run with what the adapter recorded.
   */
  async function run(
    root: string,
    options: Pick<
      Parameters<typeof runMutants>[0],
      'mutantIds' | 'threshold' | 'cache' | 'paths'
    >,
    recorded: ReturnType<typeof recordAdapter>,
  ): Promise<RecordedRun> {
    return {
      result: await runMutants({
        builtIns: createBuiltIns(recorded.adapter.name, recorded.adapter),
        concurrency: 2,
        cache: false,
        cwd: root,
        ...options,
      }),
      record: recorded.record,
      root,
    }
  }

  /**
   * Runs the mutants of `src/price.js` in a copy with a new adapter.
   *
   * @param root - Root of the copy.
   * @param cache - Whether the run uses the cache.
   * @returns Status of each mutant, by replacement.
   */
  async function readStatuses(
    root: string,
    cache: boolean,
  ): Promise<Record<string, string>> {
    let { result } = await run(
      root,
      { paths: ['src/price.js'], cache },
      recordAdapter(setup.createAdapter()),
    )
    return Object.fromEntries(
      result.results.map(({ mutant, status }) => [mutant.replacement, status]),
    )
  }

  /**
   * Runs mutants of a copy by hand.
   *
   * @param root - Root of the copy.
   * @param mutants - Mutants to apply one at a time.
   * @param listTests - Lists the test files that can reach a source, by name.
   * @returns Verdicts by hand.
   */
  function referTo(
    root: string,
    mutants: Mutant[],
    listTests: (file: string) => string[],
  ): ReturnType<typeof runReference> {
    let { binary = process.execPath, ...settings } = setup.reference(root)
    return runReference(root, mutants, {
      testFiles: file => listTests(file).map(name => `test/${name}.test.js`),
      node: binary,
      ...settings,
    })
  }

  let main = once(async () => {
    let root = await copy(MAIN_TESTS)
    let { adapter, record } = recordAdapter(setup.createAdapter())
    let both = await runBothWays(root, {
      reference: mutants =>
        referTo(
          root,
          mutants.filter(mutant => mutant.file.startsWith('src/')),
          file => [path.basename(file, '.js')],
        ),
      paths: [...MAIN_SOURCES, 'test'],
      adapter,
    })
    return { ...both, record, root }
  })
  let fast = once(async () => {
    let { reference } = await main()
    let root = await copy(MAIN_TESTS)
    let { adapter, record } = recordAdapter(setup.createAdapter())
    let both = await runBothWays(root, {
      paths: MAIN_SOURCES,
      fast: true,
      reference,
      adapter,
    })
    return { ...both, record, root }
  })
  let hang = once(async () =>
    run(
      await copy(['walk']),
      { paths: ['src/step.js'] },
      recordAdapter(setup.createAdapter()),
    ),
  )
  let hooks = once(async () =>
    run(
      await copy(['delay'], { run: { timeout: { constant: 2000 } } }),
      { paths: ['src/delay.js'] },
      recordAdapter(setup.createAdapter()),
    ),
  )

  return {
    'other-options': once(async () => {
      let root = await copy(['store', 'quick'])
      /**
       * Runs the mutants with a new adapter.
       *
       * @param name - Name of the test file the options of the adapter pick.
       * @param cache - Whether the run uses the cache.
       * @returns What the report of the run tells.
       */
      async function report(
        name: string,
        cache: boolean,
      ): Promise<ReportedRun> {
        let { record, result } = await run(
          root,
          { paths: ['src/store.js'], threshold: 80, cache },
          recordAdapter(setup.createFileAdapter(name)),
        )
        let { mutants, summary } = buildRunReport(result, {
          recheck: 'mootant run src',
          all: true,
        })
        return {
          mutants: mutants.map(({ killedIn, status, id }) => ({
            killedIn,
            status,
            id,
          })),
          started: record.context !== null,
          passed: summary.passed,
          score: summary.score,
        }
      }
      let store = await report('store', false)
      let quick = await report('quick', false)
      let cached = [
        await report('store', true),
        await report('store', true),
        await report('quick', true),
        await report('quick', true),
        await report('store', true),
      ]
      return { cached, quick, store }
    }),
    'own-timeout': once(async () => {
      let root = await copy(['long'])
      let mutant = await findMutantId(root, 'src/delay.js | condition | false')
      let { adapter, record } = recordAdapter(setup.createAdapter())
      let error: string | null = null
      try {
        await runMutants({
          builtIns: createBuiltIns(
            adapter.name,
            shortenDryRuns(adapter, { file: 3000, test: 500 }),
          ),
          paths: ['src/delay.js'],
          mutantIds: [mutant],
          concurrency: 2,
          cache: false,
          cwd: root,
        })
      } catch (error_) {
        error = error_ instanceof Error ? error_.message : String(error_)
      }
      return {
        hung: record.dryRuns.flatMap(({ result }) =>
          result.hung.map(entry => ({
            file: relate(root, entry.file),
            budget: entry.budget ?? null,
            name: entry.name,
          })),
        ),
        tests: (record.dryRuns[0]?.result.tests ?? []).map(test => ({
          covered: test.tries[0]?.covers?.includes(mutant) ?? false,
          failed: test.tries[0]?.failed ?? true,
          name: test.name,
        })),
        error,
      }
    }),
    'crash-once': once(async () => {
      let root = await copy(['guard'])
      let description = 'src/guard.js | logical-operator | ok'
      let mutant = await findMutantId(root, description)
      let marker = path.join(root, 'kill-once')
      let kill = { armed: false }
      let recorded = await run(
        root,
        { paths: ['src/guard.js'], mutantIds: [mutant] },
        recordAdapter(setup.createAdapter(), async () => {
          if (!kill.armed) {
            kill.armed = true
            await writeFile(marker, '')
          }
        }),
      )
      let { status, cause } = readVerdict(recorded, description)
      return {
        attempts: recorded.record.isolated.flatMap(({ result, plan }) => {
          let reported = new Map(result.units.map(entry => [entry.unit, entry]))
          return plan.units.flatMap((unit, index) => {
            if (unit.mutant !== mutant) {
              return []
            }
            let facts = reported.get(index)
            return [facts ? (facts.incomplete ?? 'complete') : 'no facts']
          })
        }),
        killed: kill.armed && !existsSync(marker),
        status,
        cause,
      }
    }),
    'read-lists': once(async () => {
      let { record } = await main()
      let [dry] = record.dryRuns
      let known = new Map(
        dry!.result.files.map(entry => [entry.file, entry.dependencies!]),
      )
      let given = record.isolated.flatMap(({ result, plan }) =>
        result.units
          .filter(({ inputs }) => inputs)
          .map(({ inputs, unit }) => ({
            list: inputs!.dependencies,
            ...plan.units[unit]!,
          })),
      )
      return {
        copies: given
          .filter(
            ({ file, list }) =>
              list !== known.get(file) &&
              list.every(entry => known.get(file)!.includes(entry)),
          )
          .map(({ file }) => path.basename(file)),
        shared: given.filter(({ file, list }) => list === known.get(file))
          .length,
      }
    }),
    'refused-write': once(async () => {
      let root = await copy(['settings'])
      let folder = path.join(root, 'data')
      await mkdir(folder)
      /**
       * Runs the mutants with the cache, then without it.
       *
       * @returns Statuses of both runs.
       */
      async function look(): Promise<
        Record<'cached' | 'fresh', Record<string, string>>
      > {
        await setTimeout(5)
        return {
          cached: await readStatuses(root, true),
          fresh: await readStatuses(root, false),
        }
      }
      let missing = await look()
      await writeFile(path.join(folder, 'settings'), 'dark')
      let other = await look()
      await writeFile(path.join(folder, 'settings'), 'light')
      return [missing, other, await look()]
    }),
    'renamed-tests': once(async () => {
      let { result } = await run(
        await copy(['title'], { run: { timeout: { constant: 2000 } } }),
        { paths: ['src/delay.js', 'src/price.js'] },
        recordAdapter(setup.createAdapter()),
      )
      let printed = formatRunReport(
        buildRunReport(result, { recheck: 'mootant run src', all: true }),
        'json',
        {
          recheck: 'mootant run src',
          command: 'mootant run src',
          style: createTextStyle(),
          verbose: true,
          idLength: 4,
        },
      )
      let { mutants } = JSON.parse(printed) as RunReport
      return { keepsTestIds: setup.keepsTestIds ?? false, mutants }
    }),
    'clean-up': once(async () => {
      let modes = batch ? ['strict', 'fast'] : ['strict']
      return Promise.all(
        modes.flatMap(mode =>
          ['ticket', 'queue'].map(async name => {
            let root = await copy([name])
            let untouched = await copy([name])
            let { rows } = await runBothWays(root, {
              reference: mutants => referTo(untouched, mutants, () => [name]),
              adapter: setup.createAdapter(),
              paths: ['src/price.js'],
              fast: mode === 'fast',
            })
            return { left: existsSync(path.join(root, 'ticket')), rows }
          }),
        ),
      )
    }),
    'dry-coverage': once(async () => {
      let parts = [
        readCoverage(await main()),
        readCoverage(await hang()),
        readCoverage(await hooks()),
      ]
      return {
        tests: parts
          .flatMap(part => part.tests)
          .toSorted((left, right) =>
            compareCodeUnits(
              `${left.file} ${left.name}`,
              `${right.file} ${right.name}`,
            ),
          ),
        files: parts
          .flatMap(part => part.files)
          .toSorted((left, right) => compareCodeUnits(left.file, right.file)),
      }
    }),
    'missing-file': once(async () => {
      let root = await copy(['journal'])
      let folder = path.join(root, 'data')
      await mkdir(folder)
      /**
       * What was modified in the millisecond a run starts counts as changed
       * during it.
       */
      await setTimeout(5)
      let missing = await readStatuses(root, true)
      await writeFile(path.join(folder, 'journal'), 'bread')
      return {
        fresh: await readStatuses(root, false),
        there: await readStatuses(root, true),
        missing,
      }
    }),
    hang: once(async () => {
      let recorded = await hang()
      let description = 'src/step.js | condition | false'
      let { id } = findResult(recorded.result.results, description)!.mutant
      return {
        warned: recorded.result.diagnostics.some(
          entry => entry.code === 'worker-hang' && entry.message.includes(id),
        ),
        incomplete: unique(
          readUnits(recorded, description).map(unit => unit.incomplete),
        ),
        ...readVerdict(recorded, description),
      }
    }),
    'setup-files': once(async () => {
      let { record, result, root } = await main()
      return {
        excluded: result.diagnostics
          .filter(entry => entry.code === 'test-file-excluded')
          .flatMap(entry => entry.file ?? [])
          .toSorted(),
        mutated: result.results
          .filter(entry => entry.mutant.file.startsWith('test/'))
          .map(entry => describeMutant(entry)),
        listed: record.listed!.map(file => relate(root, file)).toSorted(),
      }
    }),
    'file-lock': once(async () => {
      let roots = [(await main()).root]
      if (batch) {
        roots.push((await fast()).root)
      }
      let logs = await Promise.all(
        roots.map(root => readFile(path.join(root, 'lock.log'), 'utf8')),
      )
      let takes = logs.map(log => log.split('\n').filter(Boolean))
      return {
        overlaps: takes.flat().filter(line => line.startsWith('overlap')),
        held: takes.every(lines => lines.length > 1),
      }
    }),
    'load-error': once(async () => {
      let recorded = await main()
      let description = 'src/schema.js | logical-operator | fail()'
      let units = readUnits(recorded, description)
      return {
        incomplete: unique(units.map(unit => unit.incomplete)),
        loadErrors: unique(units.map(unit => unit.loadError)),
        ...readVerdict(recorded, description),
      }
    }),
    crash: once(async () => {
      let recorded = await main()
      let description = 'src/guard.js | logical-operator | stop()'
      let { status, cause } = readVerdict(recorded, description)
      return {
        incomplete: unique(
          readUnits(recorded, description).map(unit => unit.incomplete),
        ),
        status,
        cause,
      }
    }),
    interrupt: once(async () => {
      let root = await copy(['walk'], {
        run: { timeout: { constant: 60_000 } },
      })
      return interruptHungUnit({
        mutant: await findMutantId(root, 'src/step.js | condition | false'),
        adapter: setup.createAdapter(),
        paths: ['src/step.js'],
        root,
      })
    }),
    'unit-facts': once(async () => {
      let { record } = await main()
      return record.isolated.map(({ finished, result }) => ({
        result: result.units.toSorted((left, right) => left.unit - right.unit),
        finished: finished.toSorted((left, right) => left.unit - right.unit),
      }))
    }),
    'parallel-units': once(async () => {
      let { reference } = await main()
      return runBothWays(await copy(MAIN_TESTS), {
        adapter: (setup.createParallelAdapter ?? setup.createAdapter)(),
        paths: MAIN_SOURCES,
        parallelUnits: true,
        reference,
      })
    }),
    cleanUp: async () => {
      await Promise.all(
        copies
          .splice(0)
          .map(root => rm(root, { recursive: true, force: true })),
      )
    },
    'hook-error': once(async () =>
      readHookFacts(await main(), 'src/store.js | comparison-operator | true'),
    ),
    'hook-timeout': once(async () =>
      readHookFacts(await hooks(), 'src/delay.js | condition | false'),
    ),
    'batch-facts': once(async () => {
      let { record } = await fast()
      return record.batches
    }),
    verdicts: main,
    fast,
  }
}

/**
 * Reads the coverage of the first dry run of a recorded run, with mutants
 * described by `describeMutant`.
 *
 * @param run - Recorded run.
 * @returns Tests and test files with the mutants they covered.
 */
function readCoverage(run: RecordedRun): DryCoverage {
  let names = new Map(
    run.result.results.map(entry => [entry.mutant.id, describeMutant(entry)]),
  )
  let [dry] = run.record.dryRuns
  return {
    tests: dry!.result.tests.map(test => ({
      covers: describeMutants(test.tries[0]?.covers ?? [], names),
      file: relate(run.root, test.file),
      name: test.name,
    })),
    files: dry!.result.files.map(file => ({
      covers: describeMutants(file.covers, names),
      file: relate(run.root, file.file),
    })),
  }
}

/**
 * Gives the verdict of a mutant with the distinct suite hook facts of its units
 * and the tests they tried.
 *
 * @param run - Recorded run.
 * @param description - Mutant as `describeMutant` gives it.
 * @returns Verdict and hook facts.
 */
function readHookFacts(
  run: RecordedRun,
  description: string,
): HookFacts & Verdict {
  let units = readUnits(run, description)
  let names = new Map(run.result.tests.map(test => [test.id, test.name]))
  return {
    tried: unique(
      units.flatMap(unit =>
        unit.tests.map(facts => names.get(facts.test) ?? facts.test),
      ),
    ),
    hookErrors: unique(units.map(unit => unit.hookError)),
    timedOut: unique(units.map(unit => unit.timedOut)),
    ...readVerdict(run, description),
  }
}

/**
 * Finds the id of a mutant of a copy by its description.
 *
 * @param root - Root of the copy.
 * @param description - Mutant as `describeMutant` gives it.
 * @returns The id `listMutants` gives the mutant.
 */
async function findMutantId(
  root: string,
  description: string,
): Promise<string> {
  let [file] = description.split(' | ', 1)
  let { files } = await listMutants({ paths: [file!], cwd: root })
  let mutant = files
    .flatMap(entry => entry.mutants)
    .find(
      entry =>
        [
          entry.file,
          entry.mutator,
          entry.replacement.replaceAll(/\s+/gu, ' '),
        ].join(' | ') === description,
    )
  return mutant!.id
}

/**
 * Gives the verdict of a mutant, with the name of the test that decided it.
 *
 * @param run - Recorded run.
 * @param description - Mutant as `describeMutant` gives it.
 * @returns Status, cause, message and the deciding test.
 */
function readVerdict(run: RecordedRun, description: string): Verdict {
  let entry = findResult(run.result.results, description)!
  return {
    killedBy:
      entry.killedBy === null ?
        null
      : (run.result.tests.find(test => test.id === entry.killedBy)?.name ??
        entry.killedBy),
    message: entry.message,
    status: entry.status,
    cause: entry.cause,
  }
}

/**
 * Lists the facts of the units of a mutant, over every isolated run of a
 * record, in run order.
 *
 * @param run - Recorded run.
 * @param description - Mutant as `describeMutant` gives it.
 * @returns Facts of the units that reported.
 */
function readUnits(run: RecordedRun, description: string): IsolatedFacts[] {
  let { id } = findResult(run.result.results, description)!.mutant
  return run.record.isolated.flatMap(({ result, plan }) =>
    result.units
      .filter(unit => plan.units[unit.unit]?.mutant === id)
      .toSorted((left, right) => left.unit - right.unit),
  )
}

/**
 * Wraps a function so that it runs once, on the first call, and every call gets
 * what that call gave.
 *
 * @param run - Function to wrap.
 * @returns The wrapped function.
 */
function once<Value>(run: () => Promise<Value>): () => Promise<Value> {
  let value: Promise<Value> | null = null
  return () => (value ??= run())
}

/**
 * Describes mutants by their ids, as `describeMutant` does.
 *
 * @param ids - Mutants as the dry run names them, such as the covers of a try.
 * @param names - Descriptions by id; an id without one stays as it is.
 * @returns Descriptions in code unit order.
 */
function describeMutants(ids: string[], names: Map<string, string>): string[] {
  return ids.map(id => names.get(id) ?? id).toSorted()
}

/**
 * Turns an absolute path inside a copy into a path relative to its root, with
 * forward slashes.
 *
 * @param root - Root of the copy.
 * @param file - Absolute path.
 * @returns Relative path.
 */
function relate(root: string, file: string): string {
  return path.relative(root, file).replaceAll(path.sep, '/')
}

/**
 * Removes repeated values, keeping the first of each.
 *
 * @param values - Values to filter.
 * @returns Distinct values in their first order.
 */
function unique<Value>(values: Value[]): Value[] {
  return [...new Set(values)]
}
