import { afterEach, afterAll, expect, it, vi } from 'vitest'
import { isMainThread } from 'node:worker_threads'

import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { TestAdapter } from '../../types/adapter/test-adapter'
import type { RunInputs } from '../../types/adapter/run-inputs'

import { splitBatchResult } from './split-batch-result'
import { observeContract } from './observe-contract'
import { describeMutant } from './describe-mutant'

/**
 * A scenario of the contract suite.
 */
interface Scenario<Key extends keyof Observations> {
  /**
   * Checks what the contract of `types/adapter` promises on what the scenario
   * looks at.
   *
   * @param observation - What the scenario looks at.
   */
  check(observation: Observation<Key>): void

  /**
   * Whether the scenario applies to a suite; it applies to all when omitted.
   *
   * @param suite - The suite, with its adapters.
   * @returns True when the adapter declares what the scenario needs.
   */
  applies?(suite: Suite): boolean

  /**
   * Title of the test.
   */
  title: string
}

/**
 * How an adapter breaks the contract in a scenario today.
 */
interface Divergence<Key extends keyof Observations> {
  /**
   * Checks what the adapter does today, so that a run that never reaches its
   * verdict does not pass as the known divergence.
   *
   * @param observation - What the scenario looks at.
   */
  pin(observation: Observation<Key>): void

  /**
   * Bug, plan step or contract field the divergence belongs to, such as
   * `BUG-604`.
   */
  reference: string

  /**
   * Title of the test that pins what the adapter does today.
   */
  today: string
}

/**
 * The suite of one adapter, as scenarios register their tests in it.
 */
interface Suite {
  /**
   * Adapter of the run with parallel units.
   */
  parallelAdapter: TestAdapter

  /**
   * What each scenario looks at.
   */
  observations: Observations

  /**
   * Known divergences of the adapter.
   */
  divergences: Divergences

  /**
   * Adapter whose behavior the scenarios check; it tells which of them apply.
   */
  adapter: TestAdapter
}

/**
 * What one scenario looks at.
 */
type Observation<Key extends keyof Observations> = Awaited<
  ReturnType<Observations[Key]>
>

/**
 * What each scenario looks at, by scenario.
 */
type Observations = Omit<ReturnType<typeof observeContract>, 'cleanUp'>

/**
 * Known divergences of an adapter, by scenario.
 */
type Divergences = { [Key in keyof Observations]?: Divergence<Key> }

/**
 * Options of every test of the suite. A scenario may take long: the first
 * scenario of a run waits for the run. The tests run one at a time even under
 * `--sequence.concurrent`: they share the stubbed environment and the process
 * whose new descendants the interrupt scenario takes for its run's and kills.
 */
const SCENARIO_OPTIONS = { concurrent: false, timeout: 180_000 }

/**
 * Mutants of the contract fixture that the dry runs reach, by source file.
 */
const MUTANTS = {
  price: [
    'src/price.js | comparison-operator | price < 0',
    'src/price.js | comparison-operator | price <= 1',
    'src/price.js | comparison-operator | price == 0',
  ],
  store: [
    'src/store.js | comparison-operator | false',
    'src/store.js | comparison-operator | true',
    'src/store.js | return-value | undefined',
  ],
  guard: [
    'src/guard.js | logical-operator | ok',
    'src/guard.js | logical-operator | stop()',
    'src/guard.js | logical-operator | true',
  ],
  schema: [
    'src/schema.js | logical-operator | fail()',
    'src/schema.js | logical-operator | ready',
  ],
  delay: [
    'src/delay.js | condition | false',
    'src/delay.js | condition | true',
  ],
  step: ['src/step.js | condition | false', 'src/step.js | condition | true'],
}

/**
 * Scenarios of the contract suite, in the order of their tests. Each
 * expectation is what the contract of `types/adapter` promises, never what one
 * adapter does.
 */
let scenarios = [
  /**
   * `DryTest.name` and the covers of tries and of `DryFile`: what a test
   * reaches is its own, what a test file reaches as it loads or in suite hooks
   * is the file's.
   */
  defineScenario('dry-coverage', {
    check: observation => {
      expect(observation).toStrictEqual({
        tests: [
          { file: 'test/delay.test.js', name: 'delay > is ready', covers: [] },
          {
            name: 'passes a good value',
            file: 'test/guard.test.js',
            covers: MUTANTS.guard,
          },
          {
            name: 'isFree > is false for a price',
            file: 'test/price.test.js',
            covers: MUTANTS.price,
          },
          {
            name: 'isFree > is true for zero',
            file: 'test/price.test.js',
            covers: MUTANTS.price,
          },
          { file: 'test/schema.test.js', name: 'has the fields', covers: [] },
          {
            name: 'store > keeps a value',
            file: 'test/store.test.js',
            covers: [],
          },
          {
            covers: [
              'src/store.js | comparison-operator | false',
              'src/store.js | comparison-operator | true',
            ],
            name: 'store > refuses another kind',
            file: 'test/store.test.js',
          },
          {
            file: 'test/walk.test.js',
            covers: MUTANTS.step,
            name: 'walks to n',
          },
        ],
        files: [
          { file: 'test/delay.test.js', covers: MUTANTS.delay },
          { file: 'test/guard.test.js', covers: [] },
          { file: 'test/price.test.js', covers: [] },
          { file: 'test/schema.test.js', covers: MUTANTS.schema },
          { file: 'test/store.test.js', covers: MUTANTS.store },
          { file: 'test/walk.test.js', covers: [] },
        ],
      })
    },
    title: 'covers each mutant by the tests and test files that reach it',
  }),

  /**
   * `AdapterSession.listTestFiles`: test files and setup files, never mutated.
   */
  defineScenario('setup-files', {
    check: observation => {
      expect(observation.listed).toStrictEqual(
        expect.arrayContaining([
          'test/guard.test.js',
          'test/price.test.js',
          'test/schema.test.js',
          'test/setup.js',
          'test/store.test.js',
        ]),
      )
      expect(observation.excluded).toContain('test/setup.js')
      expect(observation.mutated).toStrictEqual([])
    },
    title: 'lists setup files with the test files, so that no run mutates them',
  }),

  defineScenario('verdicts', {
    title: 'agrees with mutants applied by hand',
    check: checkAgreement,
  }),

  defineScenario('fast', {
    check: observation => {
      expect(observation.result.mode).toBe('fast')
      expect(observation.result.runs.batch).toBeGreaterThan(0)
      checkAgreement(observation)
    },
    title: 'agrees with mutants applied by hand in fast mode',
    applies: ({ adapter }) => adapter.batch,
  }),

  defineScenario('parallel-units', {
    check: observation => {
      expect(observation.result.parallelUnits).toBe(true)
      checkAgreement(observation)
    },
    applies: ({ parallelAdapter }) => parallelAdapter.parallelUnits === true,
    title: 'agrees with mutants applied by hand with parallel units',
  }),

  /**
   * `AdapterSession.runIsolated` and `BatchPlan`: units of one test file never
   * run at the same time without parallel units.
   */
  defineScenario('file-lock', {
    check: observation => {
      expect(observation).toStrictEqual({ overlaps: [], held: true })
    },
    title: 'never runs two units of one test file at the same time',
  }),

  /**
   * `RunInputs.dependencies`: units that read no more than their test file did
   * in the dry run give its list, as the facts of every unit stay in memory
   * until the run ends.
   */
  defineScenario('read-lists', {
    check: ({ copies, shared }) => {
      expect(copies).toStrictEqual([])
      expect(shared).toBeGreaterThan(0)
    },
    title: 'shares the list of what a test file read among its units',
  }),

  /**
   * `onUnitFacts` of `AdapterSession.runIsolated`: what an interrupted run
   * saves to the cache comes from these facts, and it never holds a unit that
   * cannot tell what it read, as after a crash. The result may name more that a
   * unit read, as what units after it read.
   */
  defineScenario('unit-facts', {
    check: observation => {
      expect(observation).not.toStrictEqual([])
      for (let { finished, result } of observation) {
        let units = finished.map(facts => facts.unit)
        let told = result.filter(facts => facts.inputs)
        let ended = result.filter(facts => units.includes(facts.unit))

        expect(finished.map(withoutInputs)).toStrictEqual(
          ended.map(withoutInputs),
        )
        expect(
          listDropped(
            finished.map(facts => facts.inputs),
            ended.map(facts => facts.inputs),
          ),
        ).toStrictEqual([])
        expect(units).toStrictEqual(
          expect.arrayContaining(told.map(facts => facts.unit)),
        )
      }
    },
    title:
      'gives the facts of every unit that tells what it read before its run ends, as the result has them',
  }),

  /**
   * `onUnitFacts` of `BatchSession.runBatch`: as for isolated units. The result
   * may also have more late errors.
   */
  defineScenario('batch-facts', {
    check: observation => {
      expect(observation).not.toStrictEqual([])
      for (let { finished, result, plan } of observation) {
        let parts = splitBatchResult(result, plan.units.length)
        let units = finished.map(({ tries }) => tries[0]!.unit)
        let ended = units.map(unit => parts[unit]!)

        expect(
          finished.map(facts => ({ ...facts, inputs: [], late: [] })),
        ).toStrictEqual(ended.map(facts => ({ ...facts, inputs: [] })))
        expect(result.late).toStrictEqual(
          expect.arrayContaining(finished.flatMap(({ late }) => late)),
        )
        expect(
          listDropped(
            finished.map(facts => facts.inputs?.[0]),
            ended.map(facts => facts.inputs?.[0]),
          ),
        ).toStrictEqual([])
        expect(units).toStrictEqual([...new Set(units)])
        expect(units).toStrictEqual(
          expect.arrayContaining(result.inputs!.map(entry => entry.unit)),
        )
      }
    },
    title:
      'gives the facts of every batch unit that tells what it read before its run ends, as the result has them',
    applies: ({ adapter }) => adapter.batch,
  }),

  /**
   * `AdapterSession.runIsolated` and `AdapterSession.runBatch`: a unit that
   * leaves tests out leaves nothing on the disk for the next one that they
   * would have removed.
   */
  defineScenario('clean-up', {
    check: observation => {
      for (let { left, rows } of observation) {
        expect(rows.map(row => row.verdict)).toStrictEqual(
          rows.map(row => row.reference),
        )
        expect(rows.map(row => row.reference).toSorted()).toStrictEqual([
          'killed',
          'survived',
          'survived',
        ])
        expect(left).toBe(false)
      }
    },
    title:
      'leaves no file for the next unit that a test removes after a killed one',
  }),

  /**
   * `TestAdapter.getSessionSettings`: a run replays the dry run of an earlier
   * one only when the adapter would start with the same options, whatever
   * object holds them.
   */
  defineScenario('other-options', {
    check: ({ cached, quick, store }) => {
      expect(store).toMatchObject({ passed: true, score: 100 })
      expect(quick).toMatchObject({ passed: false, score: 66.67 })
      expect(cached).toStrictEqual([
        { ...store, started: true },
        { ...store, started: false },
        { ...quick, started: true },
        { ...quick, started: false },
        { ...store, started: true },
      ])
    },
    title:
      'reuses the dry run of an earlier run only with the same options (BUG-946)',
  }),

  /**
   * `RunInputs.dependencies`: a file that was missing when a call could have
   * read it is one, though that call made it, so a later run sees that the file
   * is there.
   */
  defineScenario('missing-file', {
    check: ({ missing, there, fresh }) => {
      expect(missing).toMatchObject({ 'price < 0': 'Survived' })
      expect(fresh).toMatchObject({ 'price < 0': 'Killed' })
      expect(there).toStrictEqual(fresh)
    },
    title:
      'runs a mutant again once a file is there that only the mutant opens, as one to append to',
  }),

  /**
   * `RunInputs.dependencies`: so is one that a call wants missing, though the
   * code reads it only when that call failed, as whether it fails tells whether
   * the file is there (BUG-981).
   */
  defineScenario('refused-write', {
    check: looks => {
      expect(looks.map(({ fresh }) => fresh['price < 0'])).toStrictEqual([
        'Survived',
        'Killed',
        'Survived',
      ])
      expect(looks.map(({ cached }) => cached)).toStrictEqual(
        looks.map(({ fresh }) => fresh),
      )
    },
    title:
      'runs a mutant again once a file comes or changes that a write of only the mutant wants missing (BUG-981)',
  }),

  /**
   * `TryFacts.test`: a mutant can change the name of a test, and an adapter
   * that makes ids of names then gives one that no test of the dry run has. The
   * full report names no test for it, and leaves no field out.
   */
  defineScenario('renamed-tests', {
    check: ({ keepsTestIds, mutants }) => {
      let file = 'test/title.test.js'
      let found = new Map(
        mutants.map(entry => [
          [entry.file, entry.mutator, entry.replacement].join(' | '),
          entry,
        ]),
      )
      expect(
        mutants.filter(entry => !Object.hasOwn(entry, 'killedBy')),
      ).toStrictEqual([])
      expect(
        found.get('src/price.js | comparison-operator | price < 0'),
      ).toMatchObject({
        killedBy: keepsTestIds ? { name: 'is true for zero', file } : null,
        cause: 'assertion',
        status: 'Killed',
        killedIn: file,
      })
      expect(found.get('src/delay.js | condition | false')).toMatchObject({
        killedBy: keepsTestIds ? { name: 'waits 10 ms', file } : null,
        cause: 'time-limit',
        status: 'Timeout',
        killedIn: file,
      })
      expect(
        found.get('src/price.js | comparison-operator | price <= 1'),
      ).toMatchObject({
        killedBy: { name: 'is false for one', file },
        cause: 'assertion',
        status: 'Killed',
        killedIn: file,
      })
    },
    title:
      'names the test of a verdict in the full report when the dry run had it, else null, also when a mutant changes its name (BUG-988)',
  }),

  /**
   * `IsolatedFacts.loadError`: the message of the load failure.
   */
  defineScenario('load-error', {
    check: observation => {
      expect(observation).toMatchObject({
        loadErrors: [expect.stringContaining('The schema has no fields.')],
        cause: 'load-error',
        incomplete: [null],
        status: 'Killed',
      })
    },
    title:
      'kills a mutant that fails a test file as it loads, with its message',
  }),

  /**
   * `IsolatedFacts.hookError`: the message of the first failed suite hook. The
   * tests under the hook never ran, so they have no tries
   * (`IsolatedFacts.tests`) and no test takes the blame.
   */
  defineScenario('hook-error', {
    check: observation => {
      expect(observation).toMatchObject({
        hookErrors: [expect.stringContaining('No store of kind memory')],
        cause: 'hook-error',
        timedOut: [false],
        status: 'Killed',
        killedBy: null,
        tried: [],
      })
    },
    title:
      'kills a mutant that fails a suite hook, with the message of the hook',
  }),

  /**
   * `IsolatedFacts.timedOut`: a suite hook that ran out of time, with its
   * message in `hookError`; as with a failed hook, the tests under it have no
   * tries and no test takes the blame.
   */
  defineScenario('hook-timeout', {
    check: observation => {
      expect(observation).toMatchObject({
        hookErrors: [expect.any(String)],
        cause: 'time-limit',
        status: 'Timeout',
        timedOut: [true],
        killedBy: null,
        tried: [],
      })
    },
    title: 'times out a mutant that keeps a suite hook past its own timeout',
  }),

  /**
   * `DryRunRequest.timeouts`: the budget of a try comes on top of the test's
   * own timeout, so a test that waits within its own timeout never hangs, and
   * its try passes and reaches the mutant.
   */
  defineScenario('own-timeout', {
    check: observation => {
      expect(observation).toStrictEqual({
        tests: [{ name: 'long > waits 5 s', covered: true, failed: false }],
        error: null,
        hung: [],
      })
    },
    title:
      'gives a test its own timeout on top of the budget of a try in the dry run',
  }),

  /**
   * `IsolatedFacts.incomplete`: a unit stopped past its budget hung.
   */
  defineScenario('hang', {
    check: observation => {
      expect(observation).toMatchObject({
        incomplete: ['hang'],
        status: 'Timeout',
        cause: 'hang',
        warned: true,
      })
    },
    title: 'times out a mutant that loops forever, with its unit hung',
  }),

  /**
   * `IsolatedFacts.incomplete`: a unit whose process ended crashed.
   */
  defineScenario('crash', {
    check: observation => {
      expect(observation).toStrictEqual({
        incomplete: ['crash'],
        status: 'Killed',
        cause: 'crash',
      })
    },
    title: 'kills a mutant that ends its test process, with its unit crashed',
  }),

  /**
   * `IsolatedFacts.incomplete`: an outside kill is a crash, or a unit without
   * facts (`IsolatedResult.units`), which the core plans once more; the mutant
   * survives its clean second unit (BUG-602).
   */
  defineScenario('crash-once', {
    check: ({ attempts, ...verdict }) => {
      expect(verdict).toStrictEqual({
        status: 'Survived',
        killed: true,
        cause: null,
      })
      expect([
        ['crash', 'complete'],
        ['no facts', 'complete'],
      ]).toContainEqual(attempts)
    },
    title:
      'lets a mutant survive when an outside kill ends its unit once (BUG-602)',
  }),

  /**
   * `AdapterContext.signal`: the adapter starts no test process and stops those
   * that run, so the call ends soon (BUG-600, BUG-601). It watches processes
   * through `ps`, and takes every new one under this process for the run's, so
   * it is left out on Windows, as the interrupt test of the command line is,
   * and in a worker thread, whose process other test files share.
   */
  defineScenario('interrupt', {
    check: observation => {
      expect(observation).toStrictEqual({
        workDirectory: false,
        rejected: true,
        started: true,
        leftovers: [],
        inCopy: [],
        soon: true,
        alive: [],
      })
    },
    title:
      'ends soon when a hung unit is aborted, leaving no process or directory (BUG-600, BUG-601)',
    applies: () => process.platform !== 'win32' && isMainThread,
  }),
]

/**
 * Registers the tests of the contract suite for one adapter: a test per
 * scenario that checks what the contract of `types/adapter` promises. For a
 * known divergence the adapter's test file names, the scenario becomes
 * `it.fails`, and a test next to it pins what the adapter does today. Call it
 * inside the `describe` of the adapter.
 *
 * @param setup - How the test runner runs the contract fixture.
 * @param divergences - Known divergences of the adapter, by scenario.
 */
export function describeAdapterContract(
  setup: Parameters<typeof observeContract>[0],
  divergences: Divergences = {},
): void {
  let observations = observeContract(setup)

  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    await observations.cleanUp()
  })

  let suite = {
    parallelAdapter: (setup.createParallelAdapter ?? setup.createAdapter)(),
    adapter: setup.createAdapter(),
    observations,
    divergences,
  }
  for (let register of scenarios) {
    register(suite)
  }
}

/**
 * Defines a scenario of the contract suite.
 *
 * @param key - What the scenario looks at.
 * @param scenario - Title and check of the scenario, and which adapters it
 *   applies to.
 * @returns A function that registers the tests of the scenario in a suite.
 */
function defineScenario<Key extends keyof Observations>(
  key: Key,
  scenario: Scenario<Key>,
): (suite: Suite) => void {
  return suite => {
    if (scenario.applies && !scenario.applies(suite)) {
      return
    }
    let observe = suite.observations[key] as () => Promise<Observation<Key>>
    let divergence = suite.divergences[key]
    if (!divergence) {
      it(scenario.title, SCENARIO_OPTIONS, async () => {
        scenario.check(await observe())
      })
      return
    }
    it.fails(
      `${scenario.title} (${divergence.reference})`,
      SCENARIO_OPTIONS,
      async () => {
        scenario.check(await observe())
      },
    )
    it(
      `${divergence.today} (${divergence.reference})`,
      SCENARIO_OPTIONS,
      async () => {
        divergence.pin(await observe())
      },
    )
  }
}

/**
 * Checks that every verdict of a run equals the verdict of a plain run of the
 * test runner with the mutant applied, and that the run decided every mutant of
 * the sources it mutated. The tests reach all of them, so each is `Killed` or
 * `Survived`, never `NoCoverage`, which a plain run cannot tell from
 * `Survived`.
 *
 * @param observation - Rows and result of `runBothWays` and whether the copy
 *   without a mutant passed by hand.
 */
function checkAgreement(
  observation: Pick<Observation<'verdicts'>, 'original' | 'result' | 'rows'>,
): void {
  expect(observation.original).toBe(true)
  expect(observation.rows.map(row => row.mutant).toSorted()).toStrictEqual(
    [
      ...MUTANTS.price,
      ...MUTANTS.guard,
      ...MUTANTS.schema,
      ...MUTANTS.store,
    ].toSorted(),
  )
  expect(
    observation.rows.filter(row => row.verdict !== row.reference),
  ).toStrictEqual([])
  expect(
    observation.result.results
      .filter(entry => entry.status !== 'Killed' && entry.status !== 'Survived')
      .map(entry => `${describeMutant(entry)}: ${entry.status}`),
  ).toStrictEqual([])
}

/**
 * Lists what units read by the facts that came before their run ended, but not
 * by its result.
 *
 * @param early - Inputs of units that came before the run ended, if known.
 * @param final - Inputs of the same units in the result.
 * @returns Paths and names, each with the position of its unit.
 */
function listDropped(
  early: readonly (RunInputs | undefined | null)[],
  final: readonly (RunInputs | undefined | null)[],
): string[] {
  return early.flatMap((inputs, index) => {
    let kept = new Set(listInputs(final[index]))
    return listInputs(inputs)
      .filter(name => !kept.has(name))
      .map(name => `${index} ${name}`)
  })
}

/**
 * Replaces what a unit read by whether its facts tell it.
 *
 * @param facts - Facts of the unit.
 * @returns The other facts as they are.
 */
function withoutInputs(
  facts: IsolatedFacts,
): Omit<IsolatedFacts, 'inputs'> & { inputs: boolean } {
  return { ...facts, inputs: Boolean(facts.inputs) }
}

/**
 * Lists all that a unit read.
 *
 * @param inputs - Inputs of the unit, if known.
 * @returns Paths of files and names of variables and values.
 */
function listInputs(inputs: RunInputs | undefined | null): string[] {
  return [...(inputs?.dependencies ?? []), ...(inputs?.environment ?? [])]
}
