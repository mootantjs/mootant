import type { AdapterSession, BatchSession } from './adapter-session'
import type { AdapterContext } from './adapter-context'

/**
 * Adapter with batch mode: in fast mode the core gives its sessions, each a
 * `BatchSession`, batch plans.
 */
export interface BatchAdapter extends AdapterFields {
  /**
   * Starts a session as every adapter does, one that has `runBatch`. A session
   * without it stops the run before any test runs.
   */
  start(context: AdapterContext): Promise<BatchSession>

  /**
   * Whether the adapter has batch mode; it never changes.
   */
  readonly batch: true
}

/**
 * Adapter without batch mode: every covered mutant runs on the isolated path,
 * in fast mode too, and its sessions need no `runBatch`.
 */
export interface IsolatedAdapter extends AdapterFields {
  /**
   * Whether the adapter has batch mode; it never changes.
   */
  readonly batch: false
}

/**
 * Bridge between the runner core and one test runner. The core plans,
 * classifies and decides; an adapter loads the tests, serves the switched
 * files, executes plans and reports raw facts. It never decides a status.
 * Adapters with options are created by a factory, such as `vitestAdapter({
 * config })`. `batch` tells the two kinds apart, so its type has to stay a
 * literal: a factory names the kind it returns or ends its object with
 * `satisfies TestAdapter`, one that gives either kind, such as a wrapper of any
 * adapter, returns each from a branch of its own, and a class implements one
 * kind. A caller with a batch plan checks `batch` before `start`, not the
 * session for `runBatch`: a session of an adapter without batch mode may still
 * have one that rejects every plan.
 */
export type TestAdapter = IsolatedAdapter | BatchAdapter

/**
 * Fields of every adapter, with or without batch mode.
 */
interface AdapterFields {
  /**
   * Starts a session: loads the test runner and its configuration once. Rejects
   * with a complete sentence when the runner is missing, has an unsupported
   * version or an unsupported configuration.
   */
  start(context: AdapterContext): Promise<AdapterSession>

  /**
   * Tells what a session started at the moment of the call would run the tests
   * with beyond the files of the project and the environment variables set by
   * then, such as the options of the factory, in strings, booleans, finite
   * numbers, arrays and plain objects. A run reuses the dry run an earlier run
   * saved, without starting the adapter, only while the value is the same. It
   * asks again right before `start` and after the last mutant, and saves its
   * own dry run only if the value stayed the same; a session should run with a
   * copy of what was told, since a change that is undone by the end goes
   * unseen. Nothing but a hash of the value is saved. Optional: without it, or
   * when it throws or its value is or holds anything else, such as undefined,
   * null, a function or a promise, the adapter cannot tell, so every run starts
   * it. Cached verdicts do not depend on the value: what changes them belongs
   * in `AdapterSession.cacheInputs` too. An adapter that takes over the members
   * of another one with a `start` of its own needs a `getSessionSettings` of
   * its own, which holds what the other one tells, as it is, in a member of its
   * value, since undefined leaves no trace in a spread or in JSON text.
   */
  getSessionSettings?(): unknown

  /**
   * Whether the adapter runs isolated units of one test file at the same time
   * when the context allows it (`AdapterContext.parallelUnits`). Optional;
   * without it the core never allows it, and a run that asks for it notes so.
   */
  parallelUnits?: boolean

  /**
   * Version of the adapter itself, part of the cache key; the version of the
   * test runner is `AdapterSession.version`. Optional.
   */
  version?: string

  /**
   * Kebab-case name shown in reports, such as `vitest`.
   */
  name: string
}
