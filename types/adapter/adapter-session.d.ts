import type { IsolatedResult, IsolatedFacts } from './isolated-result'
import type { DryRunRequest } from './dry-run-request'
import type { Diagnostic } from '../mutant/diagnostic'
import type { DryRunResult } from './dry-run-result'
import type { IsolatedPlan } from './isolated-plan'
import type { BatchResult } from './batch-result'
import type { CacheInputs } from './cache-inputs'
import type { BatchPlan } from './batch-plan'

/**
 * Live test runner of one mootant run. Methods are called one at a time.
 */
export interface AdapterSession {
  /**
   * Executes isolated units in one run. Several units may share a test file;
   * they run one after another, in plan order, never at the same time, since a
   * plain run of the test runner never runs a test file twice at once and tests
   * may rely on it (a fixed file, port or database), unless the context allows
   * parallel units (`AdapterContext.parallelUnits`).
   *
   * @param plan - Units to run.
   * @param onUnitFacts - Takes the facts of a unit while the run goes on, once
   *   nothing can change its verdict any more: the entry the result will have
   *   for the unit. Their `inputs` name all the verdict depends on; those of
   *   the result may name more, such as files that units after it read. An
   *   interrupted run has no result, so only these facts reach the cache.
   *   Called at most once per unit and never after the run ended; an adapter
   *   that learns the facts later leaves the unit out. Omitted when the cache
   *   is off.
   */
  runIsolated(
    plan: IsolatedPlan,
    onUnitFacts?: (facts: IsolatedFacts) => void,
  ): Promise<IsolatedResult>

  /**
   * Executes a batch plan in one run of the test runner. Only called when the
   * adapter has `batch`, whose sessions must have it (`BatchSession`); optional
   * for the others.
   */
  runBatch?(
    plan: BatchPlan,
    onUnitFacts?: (facts: BatchResult) => void,
  ): Promise<BatchResult>

  /**
   * Runs the selected tests without a mutant, each twice or once (see
   * `DryRunRequest.repeat`). A try is one run of a test as a plain run of the
   * test runner makes it, with the test's own repeats and retries.
   */
  dryRun(request: DryRunRequest): Promise<DryRunResult>

  /**
   * Stops the test runner and frees its resources. Safe to call twice. It may
   * give diagnostics of what failed as the test runner stopped, such as a
   * global teardown, which join the result of a run that went through. An error
   * among them keeps the verdicts of an interrupted run out of the cache, so
   * what the interrupt itself stopped (`AdapterContext.signal`) is none.
   */
  close(): Promise<Diagnostic[]> | Promise<void>

  /**
   * What every verdict of the session depends on beyond the dependencies of
   * each test file, for the cache. Called once after the last dry run.
   * Optional; without it no verdict is cached.
   */
  cacheInputs?(): Promise<CacheInputs>

  /**
   * Warnings found when the session started, such as test runner settings the
   * adapter changed. Optional.
   */
  diagnostics?: readonly Diagnostic[]

  /**
   * Absolute paths of test files and of files that set tests up (setup files,
   * global setup). They are never mutated.
   */
  listTestFiles(): Promise<string[]>

  /**
   * Version of the test runner, such as `5.0.4`. Optional; shown in reports.
   */
  version?: string

  /**
   * Most test files the runner runs at once, as it resolved its settings; the
   * core plans for this many workers. Optional; the context's `concurrency`,
   * else the available parallelism minus one, when omitted.
   */
  workers?: number
}

/**
 * Session of an adapter with batch mode (`BatchAdapter`).
 */
export interface BatchSession extends AdapterSession {
  /**
   * Executes a batch plan in one run of the test runner.
   *
   * @param plan - Units to run.
   * @param onUnitFacts - Takes the facts of a unit while the run goes on, once
   *   it ended with its suite hooks and teardown: a result that tells of this
   *   unit alone, with all its tries and its index in the plan. What the result
   *   of the run adds later about the unit may only be more `inputs` and late
   *   errors. Otherwise as for `runIsolated`.
   */
  runBatch(
    plan: BatchPlan,
    onUnitFacts?: (facts: BatchResult) => void,
  ): Promise<BatchResult>
}
